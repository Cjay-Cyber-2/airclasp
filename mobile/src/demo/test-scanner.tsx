import {useState} from 'react'
import {View} from 'react-native'
import {NativeScanner} from '../app/native-scanner.tsx'
import type {ScannerProps} from '../screens/context.ts'
import {Button} from '../ui/parts.tsx'
import {OWNER} from './drawn-frames.ts'
import {DrawnHand} from './hands.tsx'

/** The camera reader, plus a labelled drawn hand to use instead. Never part of the normal app. */
export function TestScanner(props: ScannerProps) {
  const [drawn, setDrawn] = useState(false)
  if (drawn) return <DrawnHand {...props} person={OWNER}/>
  return (
    <View style={{flex: 1}}>
      <NativeScanner {...props}/>
      <Button label="Use a drawn hand" kind="quiet" onPress={() => setDrawn(true)}/>
    </View>
  )
}
