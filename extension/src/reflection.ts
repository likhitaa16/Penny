export const reflectionTags = [
  'Hydration / Movement',
  'Cleared Brain Fog',
  'Needed a Breather',
] as const

export type ReflectionTag = typeof reflectionTags[number]
export const noteLimit = 140

export interface Reflection {
  id: number
  tag?: ReflectionTag
  note: string
  theme?: ReflectionTag
}

export function localTheme(note: string): ReflectionTag | undefined {
  if (/water|hydr|drink|walk|stretch|mov(e|ing)/i.test(note)) return reflectionTags[0]
  if (/fog|clear|focus|think/i.test(note)) return reflectionTags[1]
  if (/breath|rest|calm|pause|break/i.test(note)) return reflectionTags[2]
}
