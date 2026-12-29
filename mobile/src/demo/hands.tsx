import {useState} from 'react'
import {View} from 'react-native'
import Svg from 'react-native-svg'
import type {ScannerProps} from '../screens/context.ts'
import {HandShape} from '../ui/hand.tsx'
import {Button, Text} from '../ui/parts.tsx'
import {color} from '../ui/theme.ts'
import {drawnFrame, SIZE, type DrawnFrame} from './drawn-frames.ts'
import {useDrawnHand} from './use-drawn-hand.ts'

/** A drawn hand for people without a camera. Same reader rules, clearly labelled. */
export function DrawnHand(props: ScannerProps & {person: number}) {
  const [frame, setFrame] = useState<DrawnFrame | null>(null)
  const {shown, action, show} = useDrawnHand(props, setFrame)
  const {points} = (frame ?? drawnFrame(props.mode, props.person, 0)).hand!
  return (
    <View style={{flex: 1, alignItems: 'center', justifyContent: 'flex-end', padding: 14}}>
      <Svg style={{position: 'absolute', inset: 0, opacity: shown ? 1 : 0.25}} viewBox={`0 0 ${SIZE.width} ${SIZE.height}`}>
        <HandShape points={points} tint="#E3B79C" shade={color.surface}/>
      </Svg>
      <Text kind="metadata" tone="muted" style={{position: 'absolute', top: 12, fontSize: 12}}>Simulated hand</Text>
      {!shown && <Button label={action} kind="light" onPress={show}/>}
    </View>
  )
}
