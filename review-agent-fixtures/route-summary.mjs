// Example for the Review Agent dashboard validation.
// The planner displays zero throughput when there are no routes.
export function averageThroughput(routes) {
  if (routes.length === 0) return 0;
  const total = routes.reduce((sum, route) => sum + route.itemsPerSecond, 0);
  return total / routes.length;
}

// A route with an explicit zero limit should retain that limit.
export function effectiveLimit(route, defaultLimit) {
  return route.limit ?? defaultLimit;
}
