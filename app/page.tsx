import Funnel from './ui/Funnel';
import { headers } from 'next/headers';

export default async function Page() {
  const incoming = await headers();
  return <Funnel preview={process.env.LEAD_CAPTURE_ENABLED !== 'true'}
    heroArm={incoming.get('x-pb-hero') === 'b' ? 'b' : undefined} heroPreview={incoming.get('x-pb-hero-preview') === 'yes'} />;
}
