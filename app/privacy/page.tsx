import { redirect } from 'next/navigation'

/** The privacy notice is a section of the house rules page. */
export default function Page() {
  redirect('/rules#rules-privacy')
}
