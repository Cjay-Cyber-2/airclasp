#![cfg(test)]
extern crate std;

use super::*;
use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
};

const UNIT: i128 = 10_000_000;
const START: u64 = 1_800_000_000;
const HOUR: u64 = 3600;

struct World {
    env: Env,
    client: AirclaspReserveClient<'static>,
    token: TokenClient<'static>,
    owner: Address,
    device: SigningKey,
}

fn world() -> World {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(START);
    let issuer = Address::generate(&env);
    let asset = env.register_stellar_asset_contract_v2(issuer);
    let owner = Address::generate(&env);
    StellarAssetClient::new(&env, &asset.address()).mint(&owner, &(200 * UNIT));
    let id = env.register(AirclaspReserve, (asset.address(), 24 * HOUR));
    World {
        client: AirclaspReserveClient::new(&env, &id),
        token: TokenClient::new(&env, &asset.address()),
        owner,
        device: SigningKey::from_bytes(&[7; 32]),
        env,
    }
}

impl World {
    fn key(&self) -> BytesN<32> {
        BytesN::from_array(&self.env, &self.device.verifying_key().to_bytes())
    }
    fn open(&self, units: i128) -> u64 {
        self.client
            .open(&self.owner, &self.key(), &(units * UNIT), &(START + HOUR))
    }
    fn claim(&self, id: u64, n: u8, to: &Address, units: i128) -> Claim {
        Claim {
            reserve_id: id,
            payment_id: BytesN::from_array(&self.env, &[n; 32]),
            to: to.clone(),
            amount: units * UNIT,
            expires_at: START + 2 * HOUR,
        }
    }
    fn sign(&self, claim: &Claim) -> BytesN<64> {
        let bytes: std::vec::Vec<u8> = self.client.claim_message(claim).iter().collect();
        BytesN::from_array(&self.env, &self.device.sign(&bytes).to_bytes())
    }
}

macro_rules! assert_fails {
    ($call:expr, $error:expr) => {
        assert_eq!($call.err().unwrap().unwrap(), $error.into())
    };
}

#[test]
fn two_purchases_from_one_reserve_pay_their_own_recipients() {
    let w = world();
    let (ada, bolu) = (Address::generate(&w.env), Address::generate(&w.env));
    let id = w.open(100);
    assert_eq!(w.token.balance(&w.owner), 100 * UNIT);
    let first = w.claim(id, 1, &ada, 15);
    let second = w.claim(id, 2, &bolu, 15);
    assert_eq!(w.client.redeem(&first, &w.sign(&first)), 85 * UNIT);
    assert_eq!(w.client.redeem(&second, &w.sign(&second)), 70 * UNIT);
    assert_eq!(w.token.balance(&ada), 15 * UNIT);
    assert_eq!(w.token.balance(&bolu), 15 * UNIT);
    assert!(w.client.is_paid(&id, &first.payment_id));
}

#[test]
fn a_claim_pays_once() {
    let w = world();
    let ada = Address::generate(&w.env);
    let id = w.open(100);
    let claim = w.claim(id, 1, &ada, 15);
    let signature = w.sign(&claim);
    w.client.redeem(&claim, &signature);
    assert_fails!(w.client.try_redeem(&claim, &signature), Error::AlreadyPaid);
    assert_eq!(w.token.balance(&ada), 15 * UNIT);
}

#[test]
fn conflicting_claims_expose_the_payer_without_a_false_payment() {
    let w = world();
    let (ada, bolu) = (Address::generate(&w.env), Address::generate(&w.env));
    let id = w.open(100);
    let first = w.claim(id, 1, &ada, 80);
    let second = w.claim(id, 2, &bolu, 80);
    let proof = w.sign(&second);
    assert_fails!(
        w.client.try_report_overdraft(&second, &proof),
        Error::ReserveCoversClaim
    );
    w.client.redeem(&first, &w.sign(&first));
    assert_fails!(
        w.client.try_redeem(&second, &proof),
        Error::InsufficientReserve
    );
    assert_eq!(w.client.report_overdraft(&second, &proof), 1);
    assert_fails!(
        w.client.try_report_overdraft(&second, &proof),
        Error::AlreadyReported
    );
    assert_eq!(w.client.overdrafts(&w.owner), 1);
    assert_eq!(w.client.list_reserves(&1, &1).get(0).unwrap().overdrafts, 1);
    assert_eq!(w.token.balance(&bolu), 0);
    // A later top up still lets the holder collect.
    w.client.top_up(&id, &(60 * UNIT));
    assert_eq!(w.client.redeem(&second, &proof), 0);
    assert_eq!(w.token.balance(&bolu), 80 * UNIT);
}

#[test]
fn changed_terms_break_the_signature() {
    let w = world();
    let (ada, thief) = (Address::generate(&w.env), Address::generate(&w.env));
    let id = w.open(100);
    let claim = w.claim(id, 1, &ada, 15);
    let signature = w.sign(&claim);
    let mut swapped = claim.clone();
    swapped.to = thief;
    let mut raised = claim.clone();
    raised.amount = 16 * UNIT;
    let mut renumbered = claim.clone();
    renumbered.payment_id = BytesN::from_array(&w.env, &[9; 32]);
    let mut extended = claim;
    extended.expires_at += 1;
    for forged in [swapped, raised, renumbered, extended] {
        assert!(w.client.try_redeem(&forged, &signature).is_err());
    }
    assert_eq!(w.client.get_reserve(&id).remaining, 100 * UNIT);
}

#[test]
fn a_stranger_cannot_sign_or_report() {
    let w = world();
    let ada = Address::generate(&w.env);
    let id = w.open(10);
    let claim = w.claim(id, 1, &ada, 50);
    let bytes: std::vec::Vec<u8> = w.client.claim_message(&claim).iter().collect();
    let forged = SigningKey::from_bytes(&[8; 32]).sign(&bytes).to_bytes();
    let forged = BytesN::from_array(&w.env, &forged);
    assert!(w.client.try_redeem(&claim, &forged).is_err());
    assert!(w.client.try_report_overdraft(&claim, &forged).is_err());
    assert_eq!(w.client.overdrafts(&w.owner), 0);
}

#[test]
fn refund_waits_for_recipients_to_come_back_online() {
    let w = world();
    let ada = Address::generate(&w.env);
    let id = w.open(100);
    let claim = w.claim(id, 1, &ada, 15);
    let signature = w.sign(&claim);
    assert_fails!(w.client.try_refund(&id), Error::ClaimWindowOpen);
    // The reserve has expired but the recipient is still in time.
    w.env.ledger().set_timestamp(START + HOUR + 60);
    assert_fails!(w.client.try_top_up(&id, &UNIT), Error::ReserveExpired);
    w.client.redeem(&claim, &signature);
    w.env.ledger().set_timestamp(START + 25 * HOUR);
    assert_fails!(w.client.try_refund(&id), Error::ClaimWindowOpen);
    w.env.ledger().set_timestamp(START + 25 * HOUR + 1);
    assert_eq!(w.client.refund(&id), 85 * UNIT);
    assert_eq!(w.token.balance(&w.owner), 185 * UNIT);
    assert_fails!(w.client.try_refund(&id), Error::ReserveClosed);
    let late = w.claim(id, 2, &ada, 15);
    assert_fails!(
        w.client.try_redeem(&late, &w.sign(&late)),
        Error::ReserveClosed
    );
}

#[test]
fn expired_and_overlong_claims_are_refused() {
    let w = world();
    let ada = Address::generate(&w.env);
    let id = w.open(100);
    let mut overlong = w.claim(id, 1, &ada, 15);
    overlong.expires_at = START + 26 * HOUR;
    assert_fails!(
        w.client.try_redeem(&overlong, &w.sign(&overlong)),
        Error::ClaimExpired
    );
    let claim = w.claim(id, 2, &ada, 15);
    w.env.ledger().set_timestamp(claim.expires_at + 1);
    assert_fails!(
        w.client.try_redeem(&claim, &w.sign(&claim)),
        Error::ClaimExpired
    );
}

#[test]
fn opening_checks_amount_expiry_and_device() {
    let w = world();
    let key = w.key();
    for (amount, expiry, error) in [
        (0, START + HOUR, Error::InvalidAmount),
        (UNIT, START, Error::InvalidExpiry),
        (UNIT, START + 31 * 24 * HOUR, Error::InvalidExpiry),
    ] {
        assert_fails!(w.client.try_open(&w.owner, &key, &amount, &expiry), error);
    }
    w.open(10);
    assert_fails!(
        w.client.try_open(&w.owner, &key, &UNIT, &(START + HOUR)),
        Error::DeviceKeyInUse
    );
}

#[test]
fn recipients_can_page_through_reserves() {
    let w = world();
    for n in 1..=3u8 {
        let key = BytesN::from_array(&w.env, &[n; 32]);
        w.client.open(&w.owner, &key, &UNIT, &(START + HOUR));
    }
    assert_eq!(w.client.list_reserves(&0, &2).len(), 2);
    let rest = w.client.list_reserves(&3, &50);
    assert_eq!(rest.len(), 1);
    assert_eq!(rest.get(0).unwrap().reserve.id, 3);
}

#[test]
fn only_the_owner_opens_tops_up_and_refunds() {
    let w = world();
    let id = w.open(10);
    w.env.set_auths(&[]);
    assert!(w.client.try_top_up(&id, &UNIT).is_err());
    assert!(w.client.try_refund(&id).is_err());
    assert!(w
        .client
        .try_open(
            &w.owner,
            &BytesN::from_array(&w.env, &[3; 32]),
            &UNIT,
            &(START + HOUR)
        )
        .is_err());
}

/// The phone app and this contract must produce identical bytes. The app's test suite
/// checks its encoder against the same file.
#[test]
fn matches_the_mobile_encoder() {
    let vector: serde_json::Value =
        serde_json::from_str(include_str!("../../../mobile/src/core/claim.vector.json")).unwrap();
    let text = |name: &str| vector[name].as_str().unwrap();
    let bytes32 = |name: &str| -> [u8; 32] { hex::decode(text(name)).unwrap().try_into().unwrap() };
    let env = Env::default();
    env.ledger().set_network_id(bytes32("networkId"));
    let address = |name: &str| Address::from_str(&env, text(name));
    let asset = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let contract = address("contract");
    env.register_at(&contract, AirclaspReserve, (asset.address(), HOUR));
    let claim = Claim {
        reserve_id: text("reserveId").parse().unwrap(),
        payment_id: BytesN::from_array(&env, &bytes32("paymentId")),
        to: address("to"),
        amount: text("amount").parse().unwrap(),
        expires_at: text("expiresAt").parse().unwrap(),
    };
    let message = AirclaspReserveClient::new(&env, &contract).claim_message(&claim);
    let message: std::vec::Vec<u8> = message.iter().collect();
    assert_eq!(hex::encode(&message), text("message"));
    let key = ed25519_dalek::VerifyingKey::from_bytes(&bytes32("deviceKey")).unwrap();
    let signature: [u8; 64] = hex::decode(text("signature")).unwrap().try_into().unwrap();
    key.verify_strict(&message, &signature.into()).unwrap();
}
