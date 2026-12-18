// A demand exactly equal to the belt capacity fits on one belt.
export function fitsOnBelt(itemsPerSecond, capacity) {
  return itemsPerSecond <= capacity;
}

// Return a new list so callers can keep the original route ordering.
export function prioritizeRoutes(routes) {
  return [...routes].sort((a, b) => b.itemsPerSecond - a.itemsPerSecond);
}
