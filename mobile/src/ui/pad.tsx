import {useState} from 'react'
import {Pressable, StyleSheet, View} from 'react-native'
import {SvgXml} from 'react-native-svg'
import {PIN_LENGTH} from '../core/pin.ts'
import {Text} from './parts.tsx'
import {color, radius} from './theme.ts'

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'delete'] as const
type Key = (typeof KEYS)[number]
const VALID = /^(0|[1-9]\d{0,5})?(\.\d{0,2})?$/

/** Typing rules for amounts: no leading zeros and at most two decimals. */
export const typeAmount = (amount: string, key: Key): string => {
  if (key === 'delete') return amount.slice(0, -1)
  const next = amount === '0' && key !== '.' ? key : amount + key
  return VALID.test(next) ? next : amount
}

function Pad({onKey, decimal}: {onKey: (key: Key) => void; decimal?: boolean}) {
  return (
    <View style={styles.pad}>
      {KEYS.map(key => key === '.' && !decimal ? <View key={key} style={styles.cell}/> : (
        <View key={key} style={styles.cell}>
          <Pressable accessibilityRole="button" onPress={() => onKey(key)}
            accessibilityLabel={key === 'delete' ? 'Delete' : key === '.' ? 'Decimal point' : key}
            style={({pressed}) => [styles.key, {backgroundColor: pressed ? color.raised : key === 'delete' || key === '.' ? color.obsidian : color.surface}]}>
            {key === 'delete' ? <SvgXml width={26} height={26} xml={DELETE}/>
              : <Text kind="title" style={{fontSize: 26, letterSpacing: 0}}>{key}</Text>}
          </Pressable>
        </View>
      ))}
    </View>
  )
}

export function Keypad({amount, onChange}: {amount: string; onChange: (amount: string) => void}) {
  return <Pad decimal onKey={key => onChange(typeAmount(amount, key))}/>
}

/** Hands the PIN over as soon as its last number is typed, then starts empty again. */
export function PinPad({onPin, wrong}: {onPin: (pin: string) => void; wrong?: boolean}) {
  const [pin, setPin] = useState('')
  const press = (key: Key) => {
    const next = key === 'delete' ? pin.slice(0, -1) : pin + key
    if (next.length < PIN_LENGTH) return setPin(next)
    setPin('')
    onPin(next)
  }
  return (
    <View>
      <View accessible accessibilityLabel={`${pin.length} of ${PIN_LENGTH} numbers typed`} style={styles.dots}>
        {Array.from({length: PIN_LENGTH}, (_, i) => (
          <View key={i} style={[styles.dot, {
            backgroundColor: i < pin.length ? color.copper : color.obsidian,
            borderColor: i < pin.length || wrong ? color.copper : color.muted,
          }]}/>
        ))}
      </View>
      <Pad onKey={press}/>
    </View>
  )
}

const DELETE = `<svg viewBox="0 0 28 28"><path d="M9 6H24V22H9L3 14ZM13 11l6 6M19 11l-6 6" fill="none" stroke="${color.cream}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>`
const styles = StyleSheet.create({
  pad: {flexDirection: 'row', flexWrap: 'wrap', alignSelf: 'stretch', marginTop: 8, marginHorizontal: -4},
  cell: {width: '33.333%', padding: 4},
  key: {height: 58, borderRadius: radius.row, alignItems: 'center', justifyContent: 'center'},
  dots: {flexDirection: 'row', justifyContent: 'center', gap: 18, marginVertical: 26},
  dot: {width: 18, height: 18, borderRadius: 9, borderWidth: 2},
})
