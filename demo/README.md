# Demo wardrobe

A small made-up wardrobe for trying Vesto, for tests and for the README screenshots. It has 15 pieces, 4 looks, one
person and one trip. Nobody and nothing in it is real.

**Every picture here was made with an AI image generator.** The person does not exist. The pictures and `wardrobe.json`
are released under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/): use them for anything, no credit needed.

## Files

- `wardrobe.json`: the data, in the shape below.
- `media/<piece>.webp`: transparent cutout, 900 x 1200.
- `media/<piece>.thumb.webp`: the same picture, 360 x 480.
- `media/person.webp`: the person, transparent, 900 x 1200.
- `media/look-<name>.webp`: the person wearing a look, 900 x 1200, not transparent.

## Shape of wardrobe.json

`server/demo.ts` holds these types and loads the file. `Garment`, `Outfit`, `Collection` and `PhotoRole` come from
`shared/types.ts`.

```ts
interface DemoFile {
  person: { file: string }
  garments: DemoGarment[]
  outfits: DemoOutfit[]
  trip: DemoTrip
}

/** triageStatus starts as undecided. createdAt and updatedAt are set when the demo is loaded. */
type DemoGarment = Omit<Garment, 'photos' | 'triageStatus' | 'createdAt' | 'updatedAt'> & {
  photos: Array<{ file: string; thumb: string; role: PhotoRole }>
}

/** render is the file name of the finished picture. */
type DemoOutfit = Omit<Outfit, 'renderUrl' | 'score' | 'createdAt'> & { render: string }

type DemoTrip = Omit<Collection, 'createdAt'>
```

Every `file`, `thumb` and `render` is a file name inside `media/`. There are no separate original photos, so the cutout
stands in for the original. Every id starts with `demo-`. The person wears women's sizes.

Occasions use only the default ids. The two tees are near-duplicates and two pieces are worn, so the clear-out page has
something to show. The trip has no swimwear, so it shows a gap.
