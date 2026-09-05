import { describe, expect, it } from 'vitest';
import { MemoryRecentStorage, pushRecent, Recents, removeRecent, MAX_RECENTS } from '@/platform/recents';

describe('recents', () => {
  it('moves re-opened files to the front and caps the list', () => {
    let list = pushRecent([], { name: 'a.pdf', path: '/a.pdf', openedAt: 1 });
    list = pushRecent(list, { name: 'b.pdf', path: '/b.pdf', openedAt: 2 });
    list = pushRecent(list, { name: 'a.pdf', path: '/a.pdf', openedAt: 3 });
    expect(list.map((e) => e.path)).toEqual(['/a.pdf', '/b.pdf']);
    for (let i = 0; i < 20; i++) list = pushRecent(list, { name: `${i}.pdf`, path: `/${i}.pdf`, openedAt: i });
    expect(list).toHaveLength(MAX_RECENTS);
    expect(list[0]!.path).toBe('/19.pdf');
    expect(removeRecent(list, { name: '19.pdf', path: '/19.pdf', openedAt: 0 })[0]!.path).toBe('/18.pdf');
  });

  it('persists through the storage adapter and tolerates failures', async () => {
    const storage = new MemoryRecentStorage();
    const recents = new Recents(storage);
    await recents.add({ name: 'x.pdf', path: '/x.pdf' });
    await recents.add({ name: 'y.pdf', path: '/y.pdf' });
    expect(storage.entries.map((e) => e.name)).toEqual(['y.pdf', 'x.pdf']);
    await recents.remove(storage.entries[1]!);
    expect((await recents.list()).map((e) => e.name)).toEqual(['y.pdf']);
    await recents.clear();
    expect(await recents.list()).toEqual([]);
    const broken = new Recents({
      load: async () => {
        throw new Error('nope');
      },
      save: async () => {
        throw new Error('nope');
      },
    });
    await broken.add({ name: 'z.pdf', path: '/z.pdf' });
    expect((await broken.list()).map((e) => e.name)).toEqual(['z.pdf']);
  });

  it('matches web handles with isSameEntry', async () => {
    const h1 = { isSameEntry: async (o: unknown) => o === h1 || (o as { id?: number }).id === 1, id: 1 };
    const h1b = { isSameEntry: async (o: unknown) => (o as { id?: number }).id === 1, id: 1 };
    const recents = new Recents(new MemoryRecentStorage());
    await recents.add({ name: 'doc.pdf', handle: h1 });
    await recents.add({ name: 'doc.pdf', handle: h1b });
    expect(await recents.list()).toHaveLength(1);
  });
});
