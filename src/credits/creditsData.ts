/**
 * Who appears on the Credits page. EDIT THIS LIST: names, lines and photos are drafts until the
 * user confirms them (plan doc, "Needs from you").
 *
 * A photo goes in public/credits/<file> and is named here; without one the card shows initials on
 * the person's own colour, which is what the black-and-white to colour effect turns on.
 */
/** focus: where the face sits in the photo (CSS object-position), so every crop keeps it in frame. */
export type Person = { name: string; role: string; line: string; photo?: string; focus?: string; hue: number }
export type Section = { title: string; people: Person[] }

export const CREDITS: Section[] = [
  {
    title: 'Built by',
    people: [
      { name: 'Adrian', photo: 'adrian.jpg', focus: '55% 45%', role: 'Product and platform', line: 'Turned five separate tools into one Cyra', hue: 352 },
      { name: 'Kevin Raju', photo: 'kevin.jpg', focus: '47% 30%', role: 'Engineering', line: 'Shipped most of what you tap every day', hue: 210 },
    ],
  },
  {
    title: 'Empowered by',
    people: [
      { name: 'Joy', photo: 'joy.jpg', focus: '64% 14%', role: 'Leadership', line: 'Backed the idea from day one', hue: 32 },
      { name: 'Sujith', photo: 'sujith.jpg', focus: '50% 30%', role: 'Leadership', line: 'Kept it pointed at what the field needs', hue: 160 },
      { name: 'Saranya', role: 'Empowerment team', line: 'Line to be confirmed', hue: 280, photo: 'saranya.jpg', focus: '60% 25%' },
    ],
  },
  {
    title: 'With thanks to',
    people: [
      { name: 'Every tester', role: 'Across every state', line: 'Who told us what broke', hue: 190 },
    ],
  },
]
