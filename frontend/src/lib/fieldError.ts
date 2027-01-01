/** The attributes that tie an input to its `FieldError`, for screen readers. */
export function errorProps(id: string, message: string | undefined) {
  return message ? { 'aria-invalid': true, 'aria-describedby': `${id}-error` } : {}
}
