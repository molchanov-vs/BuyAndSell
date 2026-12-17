// Circle method. With an odd group, the player opposite the empty seat
// plays the corresponding player in the other group instead.
function withinGroup(group, step, pairs) {
  const ring = group.length % 2 ? group.length : group.length - 1;
  const centre = group[step];
  for (let i = 1; i <= Math.floor(ring / 2); i++) {
    pairs.push([group[(step + i) % ring], group[(step + ring - i) % ring]]);
  }
  if (ring === group.length) return centre;
  pairs.push([centre, group[ring]]);
}

function matchups(left, right, round, maxRounds) {
  const size = left.length;
  const step = round % (2 * size - 1);
  // Keep the original groups opposite each other as long as possible.
  // For odd groups reserve the last shift for the two unpaired players.
  const crossRounds = maxRounds <= size ? size : size - size % 2;
  if (step < crossRounds) {
    return left.map((id, i) => [id, right[(i + step) % size]]);
  }

  const pairs = [];
  const offset = step - crossRounds;
  const a = withinGroup(left, offset, pairs);
  const b = withinGroup(right, (offset + crossRounds) % size, pairs);
  if (a != null) pairs.push([a, b]);
  return pairs;
}

function partners(pairs) {
  const map = new Map();
  for (const [a, b] of pairs) {
    map.set(a, b);
    map.set(b, a);
  }
  return map;
}

// Two consecutive matchings form even cycles. Alternating the sides of
// each cycle lets everyone buy once and sell once in these two rounds.
function assignRoles(first, second) {
  const before = partners(first);
  const after = partners(second);
  const buyers = new Set();
  for (const [a, b] of first) {
    if (buyers.has(a) || buyers.has(b)) continue;
    let id = a;
    do {
      buyers.add(id);
      id = after.get(before.get(id));
    } while (id !== a);
  }
  const orient = (pairs, reverse) => pairs.map(([a, b]) =>
    buyers.has(a) !== reverse ? { buyerId: a, sellerId: b } : { buyerId: b, sellerId: a }
  );
  return [orient(first, false), orient(second, true)];
}

// Use the largest selectable round count so changing the duration of a
// scenario between rounds cannot reshuffle an already played matchup.
export function tradingSchedule(firstPairs, maxRounds) {
  const left = firstPairs.map(pair => pair.buyerId);
  const right = firstPairs.map(pair => pair.sellerId);
  const rounds = Array.from({ length: maxRounds }, (_, i) => matchups(left, right, i, maxRounds));
  for (let i = 0; i < rounds.length; i += 2) {
    const [first, second] = assignRoles(rounds[i], rounds[i + 1] ?? rounds[i]);
    rounds[i] = first;
    if (i + 1 < rounds.length) rounds[i + 1] = second;
  }
  return rounds;
}
