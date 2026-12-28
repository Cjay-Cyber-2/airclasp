import * as Haptics from 'expo-haptics'

const {NotificationFeedbackType: Note, ImpactFeedbackStyle: Impact} = Haptics
const FEEL = {
  recipientSelected: () => Haptics.selectionAsync(),
  grabArmed: () => Haptics.impactAsync(Impact.Light),
  claimStored: () => Haptics.impactAsync(Impact.Medium),
  handRejected: () => Haptics.notificationAsync(Note.Warning),
  ledgerConfirmed: () => Haptics.notificationAsync(Note.Success),
  settlementFailed: () => Haptics.notificationAsync(Note.Error),
}

/** One feel per event, as listed in design/tokens.json. Phones without a motor stay quiet. */
export const feel = (event: keyof typeof FEEL) => void FEEL[event]().catch(() => {})
