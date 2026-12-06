/** Visit every prompt once. Keep the last prompt of one shuffled round out of the first slot of the next. */
export function promptOrder(count: number, shuffled: boolean, previous?: number): number[] {
  const order = Array.from({ length: count }, (_, index) => index);
  if (!shuffled || count < 2) return order;
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  if (order[0] === previous) {
    const other = 1 + Math.floor(Math.random() * (count - 1));
    [order[0], order[other]] = [order[other], order[0]];
  }
  return order;
}
