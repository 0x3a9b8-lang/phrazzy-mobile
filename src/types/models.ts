export type Deck = {
  id: number;
  title: string;
  createdAt: string;
  /** Android SAF URI of the ZIP in the linked import folder, if this deck came from auto-import. */
  sourceZipUri: string | null;
  /** Number of cards in this deck (from DB aggregate). */
  cardCount: number;
};

export type Card = {
  id: number;
  deckId: number;
  front: string;
  back: string;
  easeFactor: number;
  intervalDays: number;
  dueAt: string;
  createdAt: string;
};

export type ReviewGrade = 0 | 1 | 2 | 3 | 4 | 5;
