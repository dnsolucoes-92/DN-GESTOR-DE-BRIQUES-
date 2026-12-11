import { useEffect, useRef, useState } from 'react'
import { parseItemPhrase, type ParsedItem } from '../lib/voice-parse'
import { Alert, Button, Card, Field, Textarea } from './ui'

// Web Speech API: tipagem mínima (não faz parte do lib.dom do TypeScript).
interface RecognitionResultEvent { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }
interface Recognition {
  lang: string; interimResults: boolean; continuous: boolean; maxAlternatives: number
  onresult: ((e: RecognitionResultEvent) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void; stop(): void; abort(): void
}
type RecognitionCtor = new () => Recognition

function getRecognition(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

const ERRORS: Record<string, string> = {
  'not-allowed': 'O microfone foi bloqueado. Libere o acesso nas permissões do navegador ou escreva a frase.',
  'service-not-allowed': 'O reconhecimento de voz não está disponível neste navegador. Escreva a frase.',
  'no-speech': 'Não ouvi nada. Tente de novo, mais perto do microfone.',
  'audio-capture': 'Nenhum microfone encontrado. Escreva a frase.',
  network: 'Sem conexão para reconhecer a voz. Escreva a frase.',
}

function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </svg>
  )
}

/**
 * Cadastro por voz ou por uma frase escrita. Interpreta no navegador e devolve a sugestão;
 * quem chama preenche o formulário, que a pessoa confere antes de salvar.
 */
export function VoiceItemEntry({ onParsed }: { onParsed: (p: ParsedItem, phrase: string) => void }) {
  const Ctor = getRecognition()
  const [phrase, setPhrase] = useState('')
  const [listening, setListening] = useState(false)
  const [error, setError] = useState<string>()
  const recRef = useRef<Recognition | null>(null)
  const finalRef = useRef('')

  useEffect(() => () => recRef.current?.abort(), [])

  function apply(text: string) {
    const t = text.trim()
    if (!t) return setError('Fale ou escreva o que você comprou.')
    setError(undefined)
    onParsed(parseItemPhrase(t), t)
  }

  function start() {
    if (!Ctor) return
    setError(undefined)
    finalRef.current = ''
    const rec = new Ctor()
    rec.lang = 'pt-BR'
    rec.interimResults = true
    rec.continuous = false
    rec.maxAlternatives = 1
    rec.onresult = (e) => {
      let interim = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]
        if (r.isFinal) finalRef.current += `${r[0].transcript} `
        else interim += r[0].transcript
      }
      setPhrase((finalRef.current + interim).trim())
    }
    rec.onerror = (e) => { if (e.error !== 'aborted') setError(ERRORS[e.error] ?? 'Não consegui entender. Tente de novo ou escreva a frase.') }
    rec.onend = () => {
      setListening(false)
      recRef.current = null
      if (finalRef.current.trim()) apply(finalRef.current)
    }
    recRef.current = rec
    try { rec.start(); setListening(true) } catch { setError('Não foi possível iniciar o microfone.') }
  }

  return (
    <Card className="mb-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-semibold">{Ctor ? 'Cadastrar falando' : 'Cadastrar em uma frase'}</h2>
          <p className="text-sm text-stone-500">Ex.: “Comprei uma bicicleta, paguei 150, gastei 30 com pneu e quero vender a 300.”</p>
        </div>
        {Ctor && (listening
          ? <Button type="button" variant="danger" onClick={() => recRef.current?.stop()}><span className="size-2 animate-pulse rounded-full bg-white" aria-hidden /> Parar</Button>
          : <Button type="button" onClick={start}><MicIcon /> Falar</Button>)}
      </div>
      <p className="sr-only" aria-live="polite">{listening ? 'Ouvindo…' : ''}</p>
      <div className="mt-3 flex flex-col gap-2">
        <Field label={Ctor ? 'Ou escreva' : 'Escreva o que você comprou'} optional>
          {(id) => <Textarea id={id} rows={2} value={phrase} onChange={(e) => setPhrase(e.target.value)} maxLength={500}
            placeholder={listening ? 'Ouvindo…' : 'comprei uma bicicleta, paguei 150…'} />}
        </Field>
        {error && <Alert tone="warning">{error}</Alert>}
        <Button type="button" variant="secondary" className="self-start" disabled={listening || !phrase.trim()} onClick={() => apply(phrase)}>Preencher campos</Button>
        {Ctor && <p className="text-xs text-stone-400">A voz é convertida em texto pelo seu navegador. Confira os campos antes de salvar.</p>}
      </div>
    </Card>
  )
}
