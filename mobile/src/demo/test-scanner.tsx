import {useState} from 'react'
import {View} from 'react-native'
import Svg, {Circle, Polyline} from 'react-native-svg'
import {NativeScanner} from '../app/native-scanner.tsx'
import type {ScannerProps} from '../screens/context.ts'
import {Button, Text} from '../ui/parts.tsx'
import {color} from '../ui/theme.ts'
import {OWNER, SIZE, type DrawnFrame} from './drawn-frames.ts'
import {useDrawnHand} from './use-drawn-hand.ts'

const FINGERS = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [0, 17, 18, 19, 20], [5, 9, 13, 17]]

/** The camera reader, plus a labelled drawn hand to use instead. Never part of the normal app. */
export function TestScanner(props: ScannerProps) {
  const [drawn, setDrawn] = useState(false)
  if (drawn) return <DrawnHand {...props}/>
  return (
    <View style={{flex: 1}}>
      <NativeScanner {...props}/>
      <Button label="Use a drawn hand" kind="quiet" onPress={() => setDrawn(true)}/>
    </View>
  )
}

function DrawnHand(props: ScannerProps) {
  const [frame, setFrame] = useState<DrawnFrame | null>(null)
  const {shown, action, show} = useDrawnHand({...props, person: OWNER}, setFrame)
  const points = frame?.hand?.points
  return (
    <View style={{flex: 1, alignItems: 'center', justifyContent: 'center'}}>
      {points && (
        <Svg style={{position: 'absolute', inset: 0}} viewBox={`0 0 ${SIZE.width} ${SIZE.height}`}>
          {FINGERS.map((line, i) => <Polyline key={i} points={line.map(at => `${points[at].x},${points[at].y}`).join(' ')}
            fill="none" stroke={color.copper} strokeWidth={6} strokeLinejoin="round"/>)}
          {points.map((point, i) => <Circle key={i} cx={point.x} cy={point.y} r={7} fill={color.cream}/>)}
        </Svg>
      )}
      {!shown && <Button label={action} onPress={show}/>}
      <Text kind="metadata" tone="muted" style={{position: 'absolute', top: 12, fontSize: 12}}>Simulated hand</Text>
    </View>
  )
}
