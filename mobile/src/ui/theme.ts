import tokens from '../../../design/tokens.json'

export const color = {...tokens.color, line: 'rgba(245,235,221,0.08)', copperSoft: 'rgba(255,152,110,0.16)'}
export const font = {
  regular: 'Inter_400Regular', medium: 'Inter_500Medium', semibold: 'Inter_600SemiBold', bold: 'Inter_700Bold',
} as const
export const {type: size, radius, motionMs, minTarget} = tokens
