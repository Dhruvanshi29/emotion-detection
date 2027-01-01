import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

const UPDATED = '1 January 2027'
const contactEmail = (import.meta.env.VITE_CONTACT_EMAIL as string | undefined)?.trim()

function Page({ title, children }: { title: string; children: ReactNode }) {
  return <article className="legal"><h1>{title}</h1>{children}</article>
}

function Contact() {
  return contactEmail
    ? <>email <a href={`mailto:${contactEmail}`}>{contactEmail}</a></>
    : <>use the <Link to="/contact">contact page</Link></>
}

export function PrivacyPolicyPage() {
  return (
    <Page title="Privacy policy">
      <p>Last updated {UPDATED}.</p>
      <h2>In short</h2>
      <ul>
        <li>You decide what to share. The microphone, camera and memory stay under your control.</li>
        <li>What you write is encrypted in our database.</li>
        <li>To answer you, your words are sent to AI companies. Please leave out names and details you would not want them to see.</li>
        <li>Saaya has no ads and does not sell your data.</li>
        <li>You can download or delete everything at any time.</li>
      </ul>
      <h2>What we keep</h2>
      <ul>
        <li><strong>Your account:</strong> email, a scrambled copy of your password, birth year, time zone, and display name if you add one.</li>
        <li><strong>What you share:</strong> chats, journal entries, moods, memories, reminders and wellness exercises.</li>
        <li><strong>Voice reflections:</strong> the written words and measurements such as pace and pauses. The recording itself is not kept.</li>
        <li><strong>Face reflections:</strong> only the scores. Your camera picture is read inside your own browser and never leaves your device.</li>
        <li><strong>Security records:</strong> sign-ins, your browser type and internet address, and the privacy choices you make.</li>
      </ul>
      <h2>Who else handles it</h2>
      <ul>
        <li><strong>AI companies:</strong> Groq, OpenRouter, NVIDIA or Google receive the text of a chat, journal entry or mood note so they can answer. Groq also turns voice recordings into words. Their own privacy policies apply.</li>
        <li><strong>Hosting:</strong> Vercel, Render and Neon run the website, the service and the database.</li>
        <li><strong>Sentry,</strong> where it is switched on, receives technical error reports. The contents of requests and your sign-in details are removed first.</li>
        <li><strong>Google,</strong> if you choose to sign in with it.</li>
      </ul>
      <h2>How long we keep it</h2>
      <p>Until you delete it. Deleting your account removes your data from our live database at once. The database company&rsquo;s own backups can hold a copy for a short time after that.</p>
      <h2>Your choices</h2>
      <p>After signing in, open <Link to="/privacy">Privacy &amp; safety</Link> to turn permissions on or off, download your data, clear one kind of data, or delete your account. For anything else, <Contact />.</p>
      <h2>Age</h2>
      <p>Saaya is for people aged 18 or older.</p>
    </Page>
  )
}

export function TermsPage() {
  return (
    <Page title="Terms of use">
      <p>Last updated {UPDATED}.</p>
      <h2>Saaya is not emergency or medical care</h2>
      <p>Saaya offers reflection and general wellbeing ideas. It does not diagnose, treat or replace a doctor or therapist. If you may be in danger, call your local emergency number, or <a href="https://findahelpline.com" target="_blank" rel="noreferrer">find a free helpline</a>.</p>
      <h2>AI can be wrong</h2>
      <p>Answers, reflections and the feelings Saaya names are made by AI. They can be mistaken. Do not base medical, legal or money decisions on them.</p>
      <h2>Your part</h2>
      <ul>
        <li>You are 18 or older.</li>
        <li>You keep your password to yourself.</li>
        <li>You do not use Saaya to harm others, break the law, or get around its safety limits.</li>
      </ul>
      <h2>Your words stay yours</h2>
      <p>You own what you write. You let us store and process it only to run Saaya for you, as the <Link to="/privacy-policy">privacy policy</Link> explains.</p>
      <h2>Therapist listings</h2>
      <p>We do not employ, supervise or recommend the people listed. Check their licence yourself before you book.</p>
      <h2>Changes and endings</h2>
      <p>Saaya may change or be unavailable at times. You can delete your account whenever you like. If these terms change in a way that matters, we will update the date above.</p>
      <p>Questions? You can <Contact />.</p>
    </Page>
  )
}

export function ContactPage() {
  return (
    <Page title="Contact">
      <p>Saaya&rsquo;s team cannot help in an emergency. If you may be in danger, call your local emergency number, or <a href="https://findahelpline.com" target="_blank" rel="noreferrer">find a free helpline</a>.</p>
      {contactEmail
        ? <p>For questions about Saaya, your data or a problem you found, email <a href={`mailto:${contactEmail}`}>{contactEmail}</a>.</p>
        : <p>For a question or a problem you found, <a href="https://github.com/Dhruvanshi29/emotion-detection/issues" target="_blank" rel="noreferrer">write to us on GitHub</a>. Everyone can read what is posted there, so please do not include anything personal.</p>}
    </Page>
  )
}
