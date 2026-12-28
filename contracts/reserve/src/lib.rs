#![no_std]
//! Airclasp reserve.
//!
//! A payer locks USDC here while online and names one device key. That device can
//! then sign payment claims with no network. Whoever holds a claim redeems it later,
//! without the payer being present.
//!
//! What this contract guarantees: a claim pays only the account written in it, pays
//! at most once, and never takes more than its reserve holds.
//!
//! What it cannot guarantee: that a claim accepted offline will still be covered when
//! it arrives. A modified phone can sign claims for more than its reserve. The first
//! ones to arrive are paid. Holders of the others can put the signed proof on record
//! with `report_overdraft`, which marks the payer's account for every later recipient.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error,
    token::TokenClient, xdr::ToXdr, Address, Bytes, BytesN, Env, Vec,
};

mod test;

const DAY_IN_LEDGERS: u32 = 17_280;
const TTL_THRESHOLD: u32 = 30 * DAY_IN_LEDGERS;
const TTL_EXTEND_TO: u32 = 90 * DAY_IN_LEDGERS;
const MAX_LIFETIME_SECS: u64 = 30 * 24 * 60 * 60;
const MAX_PAGE: u32 = 50;
const CLAIM_DOMAIN: &[u8] = b"airclasp:claim:v1";

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    InvalidAmount = 1,
    InvalidExpiry = 2,
    DeviceKeyInUse = 3,
    ReserveNotFound = 4,
    ReserveClosed = 5,
    ClaimExpired = 6,
    AlreadyPaid = 7,
    InsufficientReserve = 8,
    ClaimWindowOpen = 9,
    ReserveCoversClaim = 10,
    AlreadyReported = 11,
    ReserveExpired = 12,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Reserve {
    pub id: u64,
    pub owner: Address,
    /// Ed25519 key held by the one phone allowed to spend this reserve offline.
    pub device_key: BytesN<32>,
    pub deposited: i128,
    pub remaining: i128,
    /// Last moment the device should sign new claims.
    pub expires_at: u64,
    /// Last moment a claim can be redeemed. The owner can take back what is left after it.
    pub claim_deadline: u64,
    pub closed: bool,
}

/// A reserve plus how often its owner has been reported for overspending.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Listing {
    pub reserve: Reserve,
    pub overdrafts: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Claim {
    pub reserve_id: u64,
    /// Unique per payment. Hash of the recipient's signed request.
    pub payment_id: BytesN<32>,
    pub to: Address,
    pub amount: i128,
    pub expires_at: u64,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Token,
    ClaimWindow,
    NextId,
    Reserve(u64),
    Device(BytesN<32>),
    Paid(u64, BytesN<32>),
    Reported(u64, BytesN<32>),
    Overdrafts(Address),
}

#[contractevent(topics = ["opened"])]
pub struct Opened {
    #[topic]
    pub id: u64,
    #[topic]
    pub owner: Address,
    pub amount: i128,
}

#[contractevent(topics = ["paid"])]
pub struct Paid {
    #[topic]
    pub reserve_id: u64,
    #[topic]
    pub to: Address,
    pub payment_id: BytesN<32>,
    pub amount: i128,
}

#[contractevent(topics = ["overdraft"])]
pub struct Overdraft {
    #[topic]
    pub reserve_id: u64,
    #[topic]
    pub owner: Address,
    pub payment_id: BytesN<32>,
    pub amount: i128,
    pub remaining: i128,
}

#[contractevent(topics = ["refunded"])]
pub struct Refunded {
    #[topic]
    pub reserve_id: u64,
    pub amount: i128,
}

#[contract]
pub struct AirclaspReserve;

#[contractimpl]
impl AirclaspReserve {
    /// `token` is the only asset this contract holds. `claim_window` is how many seconds
    /// recipients have to come back online after a reserve expires.
    pub fn __constructor(env: Env, token: Address, claim_window: u64) {
        env.storage().instance().set(&Key::Token, &token);
        env.storage()
            .instance()
            .set(&Key::ClaimWindow, &claim_window);
        env.storage().instance().set(&Key::NextId, &1u64);
    }

    /// Lock `amount` for offline spending by `device_key` until `expires_at`.
    pub fn open(
        env: Env,
        owner: Address,
        device_key: BytesN<32>,
        amount: i128,
        expires_at: u64,
    ) -> u64 {
        owner.require_auth();
        if amount <= 0 {
            panic_with_error!(&env, Error::InvalidAmount);
        }
        let now = env.ledger().timestamp();
        if expires_at <= now || expires_at - now > MAX_LIFETIME_SECS {
            panic_with_error!(&env, Error::InvalidExpiry);
        }
        // One device key, one reserve. Two reserves sharing a key would make it
        // impossible for a phone to know which balance a claim draws on.
        let device = Key::Device(device_key.clone());
        if env.storage().persistent().has(&device) {
            panic_with_error!(&env, Error::DeviceKeyInUse);
        }

        bump_instance(&env);
        let id: u64 = env.storage().instance().get(&Key::NextId).unwrap();
        env.storage().instance().set(&Key::NextId, &(id + 1));

        let claim_window: u64 = env.storage().instance().get(&Key::ClaimWindow).unwrap();
        let reserve = Reserve {
            id,
            owner: owner.clone(),
            device_key,
            deposited: amount,
            remaining: amount,
            expires_at,
            claim_deadline: expires_at + claim_window,
            closed: false,
        };
        save(&env, &Key::Reserve(id), &reserve);
        save(&env, &device, &id);

        token(&env).transfer(&owner, env.current_contract_address(), &amount);
        Opened { id, owner, amount }.publish(&env);
        id
    }

    /// Add funds to an open reserve.
    pub fn top_up(env: Env, id: u64, amount: i128) -> i128 {
        let mut reserve = load(&env, id);
        reserve.owner.require_auth();
        if amount <= 0 {
            panic_with_error!(&env, Error::InvalidAmount);
        }
        if reserve.closed || env.ledger().timestamp() >= reserve.expires_at {
            panic_with_error!(&env, Error::ReserveExpired);
        }
        reserve.deposited += amount;
        reserve.remaining += amount;
        save(&env, &Key::Reserve(id), &reserve);
        token(&env).transfer(&reserve.owner, env.current_contract_address(), &amount);
        reserve.remaining
    }

    /// Pay a signed claim to the account written in it. Anyone may submit it, so the
    /// recipient never needs the payer to be present.
    pub fn redeem(env: Env, claim: Claim, signature: BytesN<64>) -> i128 {
        let mut reserve = verify(&env, &claim, &signature);
        if claim.amount > reserve.remaining {
            panic_with_error!(&env, Error::InsufficientReserve);
        }
        reserve.remaining -= claim.amount;
        save(&env, &Key::Reserve(reserve.id), &reserve);
        save(
            &env,
            &Key::Paid(claim.reserve_id, claim.payment_id.clone()),
            &claim.amount,
        );
        token(&env).transfer(&env.current_contract_address(), &claim.to, &claim.amount);
        Paid {
            reserve_id: claim.reserve_id,
            to: claim.to,
            payment_id: claim.payment_id,
            amount: claim.amount,
        }
        .publish(&env);
        reserve.remaining
    }

    /// Put a genuine claim that its reserve can no longer cover on public record.
    /// It moves no money. It returns how many times this payer has been reported.
    pub fn report_overdraft(env: Env, claim: Claim, signature: BytesN<64>) -> u32 {
        let reserve = verify(&env, &claim, &signature);
        if claim.amount <= reserve.remaining {
            panic_with_error!(&env, Error::ReserveCoversClaim);
        }
        let reported = Key::Reported(claim.reserve_id, claim.payment_id.clone());
        if env.storage().persistent().has(&reported) {
            panic_with_error!(&env, Error::AlreadyReported);
        }
        save(&env, &reported, &claim.amount);
        let key = Key::Overdrafts(reserve.owner.clone());
        let count = env.storage().persistent().get(&key).unwrap_or(0u32) + 1;
        save(&env, &key, &count);
        Overdraft {
            reserve_id: claim.reserve_id,
            owner: reserve.owner,
            payment_id: claim.payment_id,
            amount: claim.amount,
            remaining: reserve.remaining,
        }
        .publish(&env);
        count
    }

    /// Return what is left to the owner once no claim can be redeemed any more.
    pub fn refund(env: Env, id: u64) -> i128 {
        let mut reserve = load(&env, id);
        reserve.owner.require_auth();
        if reserve.closed {
            panic_with_error!(&env, Error::ReserveClosed);
        }
        if env.ledger().timestamp() <= reserve.claim_deadline {
            panic_with_error!(&env, Error::ClaimWindowOpen);
        }
        let amount = reserve.remaining;
        reserve.remaining = 0;
        reserve.closed = true;
        save(&env, &Key::Reserve(id), &reserve);
        if amount > 0 {
            token(&env).transfer(&env.current_contract_address(), &reserve.owner, &amount);
        }
        Refunded {
            reserve_id: id,
            amount,
        }
        .publish(&env);
        amount
    }

    pub fn get_reserve(env: Env, id: u64) -> Reserve {
        load(&env, id)
    }

    /// Page through reserves so a recipient's phone can keep its own copy for offline
    /// checks. A payer's word for its own balance is never enough.
    pub fn list_reserves(env: Env, start: u64, limit: u32) -> Vec<Listing> {
        let next: u64 = env.storage().instance().get(&Key::NextId).unwrap();
        let mut page = Vec::new(&env);
        let mut id = start.max(1);
        while id < next && page.len() < limit.min(MAX_PAGE) {
            let reserve = load(&env, id);
            let overdrafts = Self::overdrafts(env.clone(), reserve.owner.clone());
            page.push_back(Listing {
                reserve,
                overdrafts,
            });
            id += 1;
        }
        page
    }

    pub fn is_paid(env: Env, reserve_id: u64, payment_id: BytesN<32>) -> bool {
        env.storage()
            .persistent()
            .has(&Key::Paid(reserve_id, payment_id))
    }

    pub fn overdrafts(env: Env, owner: Address) -> u32 {
        env.storage()
            .persistent()
            .get(&Key::Overdrafts(owner))
            .unwrap_or(0)
    }

    pub fn token(env: Env) -> Address {
        env.storage().instance().get(&Key::Token).unwrap()
    }

    /// The exact bytes a device signs. Exposed so clients can check their own encoding.
    pub fn claim_message(env: Env, claim: Claim) -> Bytes {
        message(&env, &claim)
    }
}

fn message(env: &Env, claim: &Claim) -> Bytes {
    let mut bytes = Bytes::from_slice(env, CLAIM_DOMAIN);
    bytes.append(&env.ledger().network_id().into());
    bytes.append(&env.current_contract_address().to_xdr(env));
    bytes.extend_from_array(&claim.reserve_id.to_be_bytes());
    bytes.append(&claim.payment_id.clone().into());
    bytes.append(&claim.to.clone().to_xdr(env));
    bytes.extend_from_array(&claim.amount.to_be_bytes());
    bytes.extend_from_array(&claim.expires_at.to_be_bytes());
    bytes
}

/// Everything redemption and reporting have in common: a live reserve, a claim still in
/// time, never paid, and signed by the reserve's device.
fn verify(env: &Env, claim: &Claim, signature: &BytesN<64>) -> Reserve {
    let reserve = load(env, claim.reserve_id);
    if reserve.closed {
        panic_with_error!(env, Error::ReserveClosed);
    }
    if claim.amount <= 0 {
        panic_with_error!(env, Error::InvalidAmount);
    }
    if claim.expires_at > reserve.claim_deadline || env.ledger().timestamp() > claim.expires_at {
        panic_with_error!(env, Error::ClaimExpired);
    }
    if env
        .storage()
        .persistent()
        .has(&Key::Paid(claim.reserve_id, claim.payment_id.clone()))
    {
        panic_with_error!(env, Error::AlreadyPaid);
    }
    env.crypto()
        .ed25519_verify(&reserve.device_key, &message(env, claim), signature);
    reserve
}

fn token(env: &Env) -> TokenClient<'_> {
    let address: Address = env.storage().instance().get(&Key::Token).unwrap();
    TokenClient::new(env, &address)
}

fn load(env: &Env, id: u64) -> Reserve {
    env.storage()
        .persistent()
        .get(&Key::Reserve(id))
        .unwrap_or_else(|| panic_with_error!(env, Error::ReserveNotFound))
}

/// Persistent entries that expire are archived, not deleted, so a spent claim can never
/// look unspent again. Extending here only saves later callers a restore fee.
fn save<V: soroban_sdk::IntoVal<Env, soroban_sdk::Val>>(env: &Env, key: &Key, value: &V) {
    env.storage().persistent().set(key, value);
    env.storage()
        .persistent()
        .extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn bump_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}
