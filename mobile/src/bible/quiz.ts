import { BOOKS } from './books';
import { chapterVerses, type Version } from './data';

// Bible quiz: "Which book is this verse from?" using well-known verses. Everything is made on the phone.
const VERSES = [
  'GEN.1.1', 'GEN.50.20', 'EXO.20.3', 'JOS.1.9', 'RUT.1.16', '1SA.16.7', 'PSA.23.1', 'PSA.46.1', 'PSA.119.105', 'PSA.121.1',
  'PRO.3.5', 'PRO.22.6', 'ECC.3.1', 'ISA.40.31', 'ISA.53.5', 'JER.29.11', 'LAM.3.22', 'DAN.3.17', 'MIC.6.8', 'HAB.2.4',
  'MAT.5.9', 'MAT.6.33', 'MAT.28.19', 'MRK.16.15', 'LUK.2.11', 'JHN.1.1', 'JHN.3.16', 'JHN.14.6', 'ACT.1.8', 'ROM.3.23',
  'ROM.8.28', 'ROM.12.2', '1CO.13.4', '2CO.5.17', 'GAL.5.22', 'EPH.2.8', 'PHP.4.13', 'COL.3.23', '1TH.5.16', '2TI.3.16',
  'HEB.11.1', 'JAS.1.5', '1PE.5.7', '1JN.4.8', 'REV.21.4',
];

export type Question = { ref: string; text: string; options: string[]; answer: string };

function shuffle<T>(a: T[], rnd = Math.random): T[] {
  const x = [...a];
  for (let i = x.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [x[i], x[j]] = [x[j], x[i]];
  }
  return x;
}

/** Ten questions, each with four books to pick from (only one is right). */
export function makeQuiz(count = 10, rnd = Math.random, version: Version = 'kjv'): Question[] {
  return shuffle(VERSES, rnd).slice(0, count).flatMap((ref) => {
    const [code, ch, v] = ref.split('.');
    const text = chapterVerses(code, Number(ch), version)[Number(v) - 1];
    if (!text) return [];
    const wrong = shuffle(BOOKS.filter((b) => b.code !== code), rnd).slice(0, 3).map((b) => b.code);
    return [{ ref, text, options: shuffle([code, ...wrong], rnd), answer: code }];
  });
}
