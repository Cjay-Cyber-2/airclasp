import {useState} from 'react'
import {Header, Notice, Screen, Text} from '../ui/parts.tsx'
import {PinPad} from '../ui/pad.tsx'
import {plain, useApp} from './context.ts'

/** Asks for the PIN and says plainly why it was refused. `onDone` runs only after `check` passed. */
export function EnterPin({title, detail, onBack, check, onDone}: {
  title: string; detail: string; onBack?: () => void; check?: (pin: string) => void; onDone: (pin: string) => void
}) {
  const [error, setError] = useState<string | null>(null)
  return (
    <Screen header={<Header onBack={onBack}/>}>
      <Text kind="title" style={{marginTop: 12}}>{title}</Text>
      <Text tone="muted" style={{marginTop: 8, flexGrow: 1}}>{detail}</Text>
      {error && <Notice>{error}</Notice>}
      <PinPad wrong={!!error} onPin={pin => {
        try {
          check?.(pin)
        } catch (reason) {
          return setError(plain(reason))
        }
        setError(null)
        onDone(pin)
      }}/>
    </Screen>
  )
}

/** Choose a PIN and type it again. Saving it is up to `onChosen`. */
export function ChoosePin({onBack, onChosen}: {onBack?: () => void; onChosen: (pin: string) => void}) {
  const [first, setFirst] = useState<string | null>(null)
  if (!first) return (
    <EnterPin key="first" title="Choose a PIN" detail="4 numbers, just for Airclasp. You’ll type it before every payment." onBack={onBack} onDone={setFirst}/>
  )
  return (
    <EnterPin key="again" title="Type it once more" detail="So we know it’s the one you meant." onBack={() => setFirst(null)}
      check={pin => { if (pin !== first) throw new Error('That is not the same PIN. Try again') }} onDone={onChosen}/>
  )
}

export function ChangePin() {
  const {phone, back} = useApp()
  const [allowed, setAllowed] = useState(!phone.hasPin)
  if (!allowed) return <EnterPin title="Your PIN now" detail="Type your current PIN first." onBack={back} check={pin => phone.checkPin(pin)} onDone={() => setAllowed(true)}/>
  return <ChoosePin onBack={back} onChosen={pin => void phone.setPin(pin).then(back)}/>
}
