import { redirect } from 'next/navigation'

/** The terms are part of the house rules page; old and guessed addresses land there. */
export default function Page() {
  redirect('/rules')
}
