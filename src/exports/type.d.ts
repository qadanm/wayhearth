declare module "bidi-js" {
  interface BidiResult {
    levels: Uint8Array;
    paragraphs: { start: number; end: number; level: number }[];
  }

  export default function bidiFactory(): {
    getEmbeddingLevels(text: string, direction: "ltr" | "rtl"): BidiResult;
    getReorderSegments(text: string, levels: BidiResult): [number, number][];
    getReorderedString(text: string, levels: BidiResult): string;
    getMirroredCharactersMap(text: string, levels: BidiResult): Map<number, string>;
  };
}
