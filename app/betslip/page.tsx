import { redirect } from 'next/navigation'

/** The bet slip lives beside the prices on the home page; this address sends people there. */
export default function Page() {
  redirect('/#bet-slip')
}
