import { NextResponse, type NextRequest } from 'next/server';
import { heroCookie, isHeroArm } from './lib/homepage-test';

export function proxy(request: NextRequest) {
  const preview = request.nextUrl.searchParams.get('hero_preview');
  const squeeze = request.nextUrl.pathname === '/squeeze';
  if (!squeeze && !isHeroArm(preview)) {
    const headers = new Headers(request.headers);
    headers.delete('x-pb-hero');
    headers.delete('x-pb-hero-preview');
    return NextResponse.next({ request: { headers } });
  }
  const saved = request.cookies.get(heroCookie)?.value;
  const arm = isHeroArm(preview) ? preview : isHeroArm(saved) ? saved : (crypto.getRandomValues(new Uint8Array(1))[0] < 128 ? 'a' : 'b');
  const headers = new Headers(request.headers);
  headers.set('x-pb-hero', arm);
  headers.set('x-pb-hero-preview', isHeroArm(preview) ? 'yes' : 'no');
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Cache-Control', 'private, no-store');
  if (!isHeroArm(preview) && !isHeroArm(saved)) {
    response.cookies.set(heroCookie, arm, { httpOnly: true, secure: request.nextUrl.protocol === 'https:', sameSite: 'lax', path: '/', maxAge: 86400 * 90 });
  }
  return response;
}

export const config = { matcher: ['/', '/squeeze'] };
