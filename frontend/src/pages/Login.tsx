import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import FieldError from '../components/FieldError'
import { errorMessage } from '../lib/api'
import { useAuth } from '../lib/auth'
import { errorProps } from '../lib/fieldError'
import { googleAuthConfigured } from '../lib/googleAuth'

const schema = z.object({
  email: z.string().email('Enter your email, like name@example.com'),
  password: z.string().min(8, 'At least 8 characters'),
  mfa_code: z.string().regex(/^\d{6}$/, 'Use the 6-digit code').optional().or(z.literal('')),
})

/** What the server answers when the password was right but a code is needed. */
const CODE_NEEDED = 'A valid 6-digit authenticator code is required'

type Form = z.infer<typeof schema>

export default function LoginPage() {
  const { login, loginWithGoogle } = useAuth()
  const nav = useNavigate()
  const loc = useLocation() as { state?: { from?: string } }
  const [err, setErr] = useState<string | null>(null)
  const [googleBusy, setGoogleBusy] = useState(false)
  const [needsCode, setNeedsCode] = useState(false)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Form>({ resolver: zodResolver(schema), mode: 'onTouched' })

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <h1 className="text-2xl font-semibold mb-2">Welcome back. Take your time.</h1>
      <p className="text-sm text-slate-600 dark:text-slate-400 mb-6">
        Your space is just as you left it. Sign in whenever you feel ready.
      </p>
      <form
        className="space-y-4"
        onSubmit={handleSubmit(async (data) => {
          setErr(null)
          try {
            await login(data.email, data.password, data.mfa_code || undefined)
            nav(loc.state?.from ?? '/chat', { replace: true })
          } catch (e: unknown) {
            const message = errorMessage(e, 'Login failed')
            if (message !== CODE_NEEDED) setErr(message)
            else if (needsCode) setErr('That code did not work. Codes change every 30 seconds, so try the newest one.')
            else setNeedsCode(true)
          }
        })}
      >
        <div>
          <label htmlFor="login-email" className="block text-sm mb-1">Email</label>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
            {...errorProps('login-email', errors.email?.message)}
            {...register('email')}
          />
          <FieldError id="login-email" message={errors.email?.message} />
        </div>
        <div>
          <div className="flex items-center justify-between"><label htmlFor="login-password" className="block text-sm mb-1">Password</label><Link to="/forgot-password" className="text-xs text-indigo-600 hover:underline">Forgot password?</Link></div>
          <input
            id="login-password"
            type="password"
            autoComplete="current-password"
            className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
            {...errorProps('login-password', errors.password?.message)}
            {...register('password')}
          />
          <FieldError id="login-password" message={errors.password?.message} />
        </div>
        {needsCode && (
          <div>
            <label htmlFor="login-code" className="block text-sm mb-1">Authenticator code</label>
            <input
              id="login-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              autoFocus
              className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 tracking-[0.25em]"
              {...errorProps('login-code', errors.mfa_code?.message)}
              {...register('mfa_code')}
            />
            <p className="text-sm text-slate-500 mt-1">Your password is right. Enter the 6 digits from your authenticator app.</p>
            <FieldError id="login-code" message={errors.mfa_code?.message} />
          </div>
        )}
        {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
        <button
          type="submit"
          disabled={isSubmitting || googleBusy}
          className="w-full rounded-md bg-indigo-600 text-white py-2 hover:bg-indigo-700 disabled:opacity-50"
        >
          {isSubmitting ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      {googleAuthConfigured && (
        <>
          <div className="my-5 flex items-center gap-3 text-xs text-slate-500">
            <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
            or
            <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
          </div>
          <button
            type="button"
            disabled={googleBusy || isSubmitting}
            className="w-full rounded-md border border-slate-300 dark:border-slate-700 py-2 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            onClick={async () => {
              setErr(null)
              setGoogleBusy(true)
              try {
                await loginWithGoogle()
                nav(loc.state?.from ?? '/chat', { replace: true })
              } catch (e: unknown) {
                setErr(errorMessage(e, 'Google sign-in failed'))
                setGoogleBusy(false)
              }
            }}
          >
            {googleBusy ? 'Opening Google…' : 'Continue with Google'}
          </button>
        </>
      )}
      <p className="text-sm text-slate-500 mt-6 text-center">
        No account?{' '}
        <Link to="/register" className="text-indigo-600 hover:underline">
          Create account
        </Link>
      </p>
    </div>
  )
}
