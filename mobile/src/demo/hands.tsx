import {useState} from 'react'
import {View} from 'react-native'
import {classifyPose} from '../core/palm.ts'
import type {ScannerProps} from '../screens/context.ts'
import {Hand} from '../ui/hand.tsx'
import {Button, Text} from '../ui/parts.tsx'
import {drawnFrame, type DrawnFrame} from './drawn-frames.ts'
import {useDrawnHand} from './use-drawn-hand.ts'

/** A drawn hand for people without a camera. Same reader rules, clearly labelled. */
export function DrawnHand(props: ScannerProps & {person: number}) {
  const [frame, setFrame] = useState<DrawnFrame | null>(null)
  const {shown, action, show} = useDrawnHand(props, setFrame)
  const {points} = (frame ?? drawnFrame(props.mode, props.person, 0)).hand!
  return (
    <View style={{flex: 1, alignItems: 'center', justifyContent: 'flex-end', padding: 14}}>
      <View style={{position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', opacity: shown ? 1 : 0.3}}>
        <Hand closed={classifyPose(points) === 'fist'} size={300} tint="cream"/>
      </View>
      <Text kind="metadata" tone="muted" style={{position: 'absolute', top: 12, fontSize: 12}}>Simulated hand</Text>
      {!shown && <Button label={action} kind="light" onPress={show}/>}
    </View>
  )
}
