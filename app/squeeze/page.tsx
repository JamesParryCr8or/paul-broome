import Funnel from '../ui/Funnel';
import { headers } from 'next/headers';

export default async function SqueezePage() {
  const incoming = await headers();
  return <Funnel preview={process.env.LEAD_CAPTURE_ENABLED !== 'true'} squeeze
    heroArm={incoming.get('x-pb-hero') === 'b' ? 'b' : 'a'} heroPreview={incoming.get('x-pb-hero-preview') === 'yes'} />;
}
