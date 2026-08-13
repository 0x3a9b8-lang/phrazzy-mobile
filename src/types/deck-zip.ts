export type DeckZipJson = {
  name: string;
  isSpacedRepetition: boolean;
  isTranslationEnabled: boolean;
  isTutorial: boolean;
  cards: {
    level: number;
    completed: boolean;
    frontText: string;
    backText: string;
  }[];
};
