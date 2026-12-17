import type { VoiceBindings } from "./voices";
export const characterFields = {
  name: ["姓名", 8],
  tag: ["人物称号", 16],
  style: ["性格与发言习惯", 100],
  likes: ["喜欢", 50],
  dislikes: ["不喜欢", 50],
  habit: ["小习惯", 80],
  quote: ["口头禅", 60],
  story: ["村里的小故事", 180],
  voice: ["声音设定", 140],
  soul: ["对局人格", 600],
} as const;
export type CharacterField = keyof typeof characterFields;
export type Character = Record<CharacterField, string> & {
  id: string;
  color: string;
  portrait: string;
};
export type CastBook = { people: Character[]; revision: number; voiceBindings?:VoiceBindings };
