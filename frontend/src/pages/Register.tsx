import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Link, useNavigate } from 'react-router-dom'
import FieldError from '../components/FieldError'
import { errorMessage } from '../lib/api'
import { useAuth } from '../lib/auth'
import { errorProps } from '../lib/fieldError'

const schema = z.object({
  email: z.string().email('Enter your email, like name@example.com'),
  password: z.string().min(8, 'At least 8 characters'),
  display_name: z.string().max(80).optional(),
  dob_year: z
    .number('Enter the year you were born, like 1990')
    .int('Enter the year you were born, like 1990')
    .min(1900, 'Enter all four digits, like 1990')
    .max(new Date().getFullYear() - 18, 'You must be at least 18 to use Saaya'),
})
type Form = z.infer<typeof schema>

export default function RegisterPage() {
  const { register: doRegister } = useAuth()
  const nav = useNavigate()
  const [err, setErr] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Form>({ resolver: zodResolver(schema), mode: 'onTouched' })

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <h1 className="text-2xl font-semibold mb-2">A calm space of your own.</h1>
      <p className="text-sm text-slate-600 dark:text-slate-400 mb-6">
        Begin gently. You can shape your preferences and privacy choices later.
      </p>
      <form
        className="space-y-4"
        onSubmit={handleSubmit(async (data) => {
          setErr(null)
          try {
            await doRegister(data.email, data.password, data.display_name, data.dob_year)
            nav('/onboarding', { replace: true })
          } catch (e: unknown) {
            setErr(errorMessage(e, 'Registration failed'))
          }
        })}
      >
        <div>
          <label htmlFor="register-email" className="block text-sm mb-1">Email</label>
          <input
            id="register-email"
            type="email"
            autoComplete="email"
            className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
            {...errorProps('register-email', errors.email?.message)}
            {...register('email')}
          />
          <FieldError id="register-email" message={errors.email?.message} />
        </div>
        <div>
          <label htmlFor="register-password" className="block text-sm mb-1">Password</label>
          <input
            id="register-password"
            type="password"
            autoComplete="new-password"
            className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
            {...errorProps('register-password', errors.password?.message)}
            {...register('password')}
          />
          <FieldError id="register-password" message={errors.password?.message} />
        </div>
        <div>
          <label htmlFor="register-birth-year" className="block text-sm mb-1">Birth year</label>
          <input
            id="register-birth-year"
            type="number"
            inputMode="numeric"
            autoComplete="bday-year"
            className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
            {...errorProps('register-birth-year', errors.dob_year?.message)}
            {...register('dob_year', { valueAsNumber: true })}
          />
          <FieldError id="register-birth-year" message={errors.dob_year?.message} />
        </div>
        <div>
          <label htmlFor="register-name" className="block text-sm mb-1">Display name (optional)</label>
          <input
            id="register-name"
            type="text"
            className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
            {...register('display_name')}
          />
        </div>
        {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full rounded-md bg-indigo-600 text-white py-2 hover:bg-indigo-700 disabled:opacity-50"
        >
          {isSubmitting ? 'Creating your account…' : 'Create account'}
        </button>
        <p className="text-sm text-slate-500">
          By continuing you confirm that you are 18 or older and understand that Saaya is not emergency or medical care. You also agree to the{' '}
          <Link to="/terms" className="underline">terms</Link> and <Link to="/privacy-policy" className="underline">privacy policy</Link>.
        </p>
      </form>
      <p className="text-sm text-slate-500 mt-6 text-center">
        Already a member?{' '}
        <Link to="/login" className="text-indigo-600 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  )
}
