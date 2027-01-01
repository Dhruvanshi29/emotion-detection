import { useRef } from 'react'
import { localHelp } from '../lib/helplines'

const action = 'inline-flex min-h-11 items-center justify-center rounded-md px-4 font-semibold'

/** People to reach right now, one tap each, for the country the device is in. */
export default function HelpLines() {
  const help = localHelp()
  return (
    <div className="flex flex-col gap-4">
      <p>If you might be in danger, call emergency services now. You do not have to be sure.</p>
      {help && (
        <>
          <a href={`tel:${help.emergency}`} className={`${action} w-full bg-rose-700 text-white`}>Call {help.emergency} (emergency)</a>
          {help.lines.map((line) => (
            <div key={line.name}>
              <p><strong>{line.name}</strong>: someone to talk to. {line.note}.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <a href={`tel:${line.call.replaceAll(' ', '')}`} className={`${action} flex-1 border border-rose-700 text-rose-700 dark:border-rose-300 dark:text-rose-200`}>Call {line.call}</a>
                {line.text && <a href={`sms:${line.text}`} className={`${action} flex-1 border border-rose-700 text-rose-700 dark:border-rose-300 dark:text-rose-200`}>Text {line.text}</a>}
              </div>
            </div>
          ))}
        </>
      )}
      <p className="text-sm">
        {help ? `These numbers are for ${help.country}. Somewhere else? ` : 'Your local emergency number is the fastest help. '}
        <a href="https://findahelpline.com" target="_blank" rel="noreferrer" className="font-semibold underline">Find a free helpline in your country</a>
      </p>
    </div>
  )
}

/** In the header of every signed-in page, on every screen size. */
export function HelpButton() {
  const dialog = useRef<HTMLDialogElement>(null)
  return (
    <>
      <button type="button" className="help-button" onClick={() => dialog.current?.showModal()}>Get help now</button>
      <dialog ref={dialog} aria-labelledby="help-title" className="help-dialog">
        <h2 id="help-title">Get help now</h2>
        <HelpLines />
        <form method="dialog"><button className="button button--ghost">Close</button></form>
      </dialog>
    </>
  )
}

export function HelpCard() {
  return (
    <section aria-label="Help right now" className="my-3 max-w-md rounded-xl border border-rose-300 bg-rose-50 p-4 text-slate-900 dark:border-rose-700 dark:bg-rose-950/40 dark:text-rose-100">
      <h2 className="mb-2 text-lg font-semibold">You deserve help right now</h2>
      <HelpLines />
    </section>
  )
}
