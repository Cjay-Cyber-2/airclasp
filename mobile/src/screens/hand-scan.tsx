import {useState} from 'react'
import {View} from 'react-native'
import type {PalmCode} from '../core/palm.ts'
import type {Hint, ScanMode} from '../core/scan.ts'
import {Button, Moment, Text} from '../ui/parts.tsx'
import {color, radius} from '../ui/theme.ts'
import {useApp} from './context.ts'
import {hints, scanTitles} from './words.ts'

const PROBLEMS = {
  denied: 'Airclasp needs the camera to see your palm. Allow it in settings, then try again.',
  missing: 'No camera was found here.',
  busy: 'Another app is using the camera. Close it, then try again.',
  failed: 'The palm reader could not start. Please try again.',
}

/** The live camera step. It finishes only when the scanner reports a complete gesture. */
export function HandScan({mode, detail, onPalms, onCancel}: {
  mode: ScanMode; detail: string; onPalms: (palms: PalmCode[], simulated: boolean) => void; onCancel: () => void
}) {
  const {Scanner} = useApp()
  const [hint, setHint] = useState<{hint: Hint; captured: number} | null>(null)
  const [problem, setProblem] = useState<keyof typeof PROBLEMS | null>(null)
  const [attempt, setAttempt] = useState(0)
  const text = problem ? PROBLEMS[problem] : hint ? hints[hint.hint] : 'Starting the camera'
  return (
    <Moment title={scanTitles[mode]} detail={detail}
      picture={
        <View style={{alignSelf: 'stretch', flex: 1, minHeight: 280, maxHeight: 420, marginTop: 20, borderRadius: radius.card, overflow: 'hidden', backgroundColor: color.surface}}>
          {!problem && <Scanner key={attempt} mode={mode} onPalms={onPalms} onError={setProblem}
            onHint={(next, captured) => setHint({hint: next, captured})}/>}
        </View>
      }
      footer={<>
        {problem && <Button label="Try again" onPress={() => { setProblem(null); setHint(null); setAttempt(attempt + 1) }}/>}
        <Button label="Cancel" kind={problem ? 'quiet' : 'primary'} onPress={onCancel}/>
      </>}>
      <Text center announce style={{marginTop: 16, minHeight: 44}}>
        {text}{mode === 'enroll' && !problem ? ` · ${hint?.captured ?? 0} of 3` : ''}
      </Text>
    </Moment>
  )
}
