/** Click through a whole taste-test session with a seeded "user" (tests and tools). */
import { createRng } from '../../src/core/prng';
import {
	newSession,
	play,
	type ImageLookup,
	type Opening,
	type RoundId,
	type Session
} from '../../src/design/core/session';

export function simulate(
	seed: number,
	userSeed: number,
	opening: Partial<Opening> = {},
	opts: { skip?: RoundId[]; images?: ImageLookup; available?: (style: string) => boolean } = {}
): Session {
	const user = createRng(userSeed);
	let session = newSession(seed, {
		format: 'web',
		content: 'lifestyle',
		lang: 'en',
		industry: null,
		stack: null,
		...opening
	});
	for (let guard = 0; guard < 20; guard++) {
		const { next } = play(session, opts.images, opts.available);
		if (!next) break;
		if (next.canSkip && opts.skip?.includes(next.id)) {
			session = {
				...session,
				picks: [...session.picks, { round: next.id, primary: null, secondary: null, skipped: true }]
			};
			continue;
		}
		const c = next.candidates;
		const i = user.int(c.length);
		const j = (i + 1 + user.int(c.length - 1)) % c.length;
		session = {
			...session,
			picks: [
				...session.picks,
				{
					round: next.id,
					primary: c[i]!.value,
					secondary: c.length > 1 ? c[j]!.value : null,
					...(next.id === '8' ? { density: 'medium' as const } : {})
				}
			]
		};
	}
	return session;
}
