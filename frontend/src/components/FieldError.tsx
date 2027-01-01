/** What is wrong with the input called `id`: read out when it appears, and again on returning to the input. */
export default function FieldError({ id, message }: { id: string; message: string | undefined }) {
  return message ? <p id={`${id}-error`} role="alert" className="mt-1 text-sm text-red-600">{message}</p> : null
}
