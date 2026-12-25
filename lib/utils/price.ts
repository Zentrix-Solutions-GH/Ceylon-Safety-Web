export function formatPrice(cents: number): string {
  return (cents / 100).toLocaleString("en-LK", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatCount(n: number): string {
  return n.toLocaleString("en-LK");
}
