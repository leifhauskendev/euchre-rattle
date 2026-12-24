// A solver for 500 with every hand face up: how many tricks a side takes when
// everyone plays perfectly. It is NOT proved, unlike the Pfeffer solver in
// ../../src/lib.rt. The tests check it against a plain search instead.
//
// It is alpha-beta search with four speedups: likely winners are tried first,
// cards that touch in one hand are tried once, winners that can be cashed at once
// are counted without playing them, and positions already solved are remembered. Build it with solver/build.sh.
//
// Card numbers outside: suit * 11 + rank, suits C D H S, ranks 4 to ace, and 44
// for the joker. Inside, each suit is 13 bits in order of strength:
//   trump   4 5 6 7 8 9 10 Q K A left right joker
//   others  4 5 6 7 8 9 10 J Q K A
// and in no-trump and nullo the joker is bit 52, a suit of its own.

typedef unsigned long long u64;
typedef unsigned u32;
typedef unsigned char u8;

#define JOKER 52
#define SM(s) ((s) == 4 ? 1ull << JOKER : 0x1fffull << (13 * (s)))
#define TABLE_BITS 19

int input[64];
int output[64];

static u64 H[4];
static int trump, out, nullo, cmask, size;
static u32 generation;

typedef struct {
  u64 a, b;
  u32 gen;
  signed char lo, hi;
} Entry;
static Entry table[1 << TABLE_BITS];

// Squeezes out of 7 bits the ones not in a mask.
static u8 squeeze7[128][128];
static int ready;

static void prepare(void) {
  for (int m = 0; m < 128; m++)
    for (int v = 0; v < 128; v++) {
      int r = 0, k = 0;
      for (int i = 0; i < 7; i++)
        if (m >> i & 1) r |= (v >> i & 1) << k++;
      squeeze7[m][v] = r;
    }
  ready = 1;
}

static int suit_of(int c) { return c == JOKER ? 4 : c / 13; }
static int top_of(u64 x) { return 63 - __builtin_clzll(x); }

static int next_seat(int s) {
  s = (s + 1) & 3;
  return s == out ? (s + 1) & 3 : s;
}

static int beats(int c, int best) {
  if (best == JOKER) return 0;
  if (c == JOKER) return 1;
  int a = suit_of(c), b = suit_of(best);
  if (a == b) return c > best;
  return a == trump;
}

static int turn(int seat, int k, int led, int best, int bseat, u64 trick, int need, int left);

// Tricks the leader can take at once by leading winners.
static int quick(u64 all, int lead) {
  u64 mine = H[lead], theirs = 0;
  int n = 0;
  for (int s = 0; s < 4; s++)
    if ((cmask >> s & 1) != (cmask >> lead & 1)) theirs |= H[s];
  // Once they have nothing to trump with, plain suits run too.
  int safe = !(theirs & (trump < 4 ? SM(trump) : 1ull << JOKER));
  // Trumps first: running them all out makes the rest safe.
  for (int i = 0; i < 4; i++) {
    int s = trump < 4 ? (trump + i) & 3 : i;
    if (s != trump && !safe) break;
    u64 left = all & SM(s), own = mine & SM(s);
    if (!own) continue;
    int k = 0;
    for (; left && own >> top_of(left) & 1; left ^= 1ull << top_of(left)) k++;
    // When nobody else has any left, the small ones win as well.
    int most = 0;
    for (int q = 0; q < 4; q++)
      if (q != lead) {
        int m = __builtin_popcountll(H[q] & SM(s));
        if (m > most) most = m;
      }
    n += k >= most ? __builtin_popcountll(own) : k;
    if (s == trump && k >= most) safe = 1;
  }
  return n;
}

// From the start of a trick led by `lead`, does the counted side take `need`
// or more of the `left` tricks?
static int start(int lead, int need, int left) {
  if (need <= 0) return 1;
  if (need > left) return 0;
  if (left == 1) {
    // One card each: just see who wins. A lone joker names whatever it likes,
    // and nothing beats it.
    int best = top_of(H[lead]), who = lead;
    for (int s = next_seat(lead); s != lead; s = next_seat(s))
      if (beats(top_of(H[s]), best)) best = top_of(H[s]), who = s;
    return cmask >> who & 1;
  }
  u64 all = H[0] | H[1] | H[2] | H[3];
  if (!nullo) {
    int mine = cmask >> lead & 1, w = quick(all, lead);
    if (mine ? w >= need : left - w < need) return mine;
    if (trump < 4 && (all & SM(trump))) {
      // The highest trumps left, all in one hand, are sure tricks whoever leads.
      u64 t = all & SM(trump);
      int seat = 0, n = 0;
      while (!(H[seat] >> top_of(t) & 1)) seat++;
      for (; t && H[seat] >> top_of(t) & 1; t ^= 1ull << top_of(t)) n++;
      int own = cmask >> seat & 1;
      // The side on lead can cash its winners in plain suits only after these.
      if (own ? n >= need : left - n < need) return own;
    }
  }
  // The position with gone cards squeezed out: who holds each card that's left.
  u64 x = H[1] | H[3], y = H[2] | H[3], a = 0, b = 0;
  int at = 0;
  u64 lengths = 0;
  for (int s = 0; s < 4; s++) {
    u32 m = all >> (13 * s) & 0x1fff, p = x >> (13 * s) & 0x1fff, q = y >> (13 * s) & 0x1fff;
    int low = __builtin_popcount(m & 127), n = __builtin_popcount(m);
    a |= (u64)(squeeze7[m & 127][p & 127] | (u32)squeeze7[m >> 7][p >> 7] << low) << at;
    b |= (u64)(squeeze7[m & 127][q & 127] | (u32)squeeze7[m >> 7][q >> 7] << low) << at;
    at += n;
    lengths |= (u64)n << (4 * s);
  }
  a |= (x >> JOKER & 1) << 44 | (u64)lead << 45 | (u64)left << 47;
  b |= (y >> JOKER & 1) << 44 | lengths << 45 | (all >> JOKER & 1) << 61;
  u64 h = (a * 0x9E3779B97F4A7C15ull) ^ (b * 0xC2B2AE3D27D4EB4Full);
  h ^= h >> 29;
  // Two places to look. The one with more tricks left is worth more, so the
  // other gives way.
  Entry *e = &table[h & ((1 << TABLE_BITS) - 2)];
  if (!(e->gen == generation && e->a == a && e->b == b)) {
    Entry *f = e + 1;
    int here = f->gen == generation && f->a == a && f->b == b;
    if (here || (e->gen == generation && (e->a >> 47 & 15) >= left)) e = f;
  }
  if (e->gen == generation && e->a == a && e->b == b) {
    if (e->lo >= need) return 1;
    if (e->hi < need) return 0;
  }
  int r = turn(lead, 0, -1, -1, -1, 0, need, left);
  if (!(e->gen == generation && e->a == a && e->b == b)) {
    e->gen = generation;
    e->a = a;
    e->b = b;
    e->lo = 0;
    e->hi = left;
  }
  if (r) {
    if (need > e->lo) e->lo = need;
  } else if (need - 1 < e->hi) {
    e->hi = need - 1;
  }
  return r;
}

// The same after `seat` plays card `c`, as the k-th card of the trick.
static int after(int seat, int k, int led, int best, int bseat, u64 trick, int c, int need, int left) {
  int wins = k == 0 || beats(c, best);
  int b = wins ? c : best, bs = wins ? seat : bseat;
  if (k + 1 == size) return start(bs, need - (cmask >> bs & 1), left - 1);
  return turn(next_seat(seat), k + 1, led, b, bs, trick | 1ull << c, need, left);
}

// Whether `seat` could win a trick led in `led` over the card `best`.
static int can_beat(int seat, int led, int best) {
  u64 h = H[seat], f = h & SM(led);
  if (f) return beats(top_of(f), best);
  if (!h) return 0;
  if (trump == 4) return h >> JOKER & 1 && best != JOKER;
  f = h & SM(trump);
  return f && beats(top_of(f), best);
}

static int turn(int seat, int k, int led, int best, int bseat, u64 trick, int need, int left) {
  u64 hand = H[seat], m = hand;
  if (k) {
    u64 f = hand & SM(led);
    if (f) m = f;
  }
  int counted = cmask >> seat & 1;
  int wants = counted ^ nullo;  // in nullo the bidder wants no tricks
  int moves[16], scores[16], n = 0;
  u64 in_play = H[0] | H[1] | H[2] | H[3] | trick;
  while (m) {
    int c = top_of(m);
    m ^= 1ull << c;
    int s = suit_of(c);
    u64 higher = in_play & SM(s) & ~((2ull << c) - 1);
    if (higher && (hand >> __builtin_ctzll(higher) & 1)) continue;  // touches a higher card here
    int v, more = 0, r = s == 4 ? 20 : c % 13;
    if (!k) {
      int l = s == 4 ? 0 : s, a = next_seat(seat), z = (seat + 3) & 3;
      if (!nullo) {
        // Sure winners first, then cards to a partner who will win the trick.
        int threat = can_beat(a, l, c) || can_beat(z, l, c), p = (seat + 2) & 3;
        u64 f = H[p] & SM(l);
        int pc = f ? top_of(f) : trump < 4 && H[p] & SM(trump) ? top_of(H[p] & SM(trump)) : -1;
        if (!threat) v = 100 + (s == trump ? 20 : 0) + (r >> 2);
        else if (pc >= 0 && !can_beat(a, l, pc) && !can_beat(z, l, pc)) v = 60 - r;
        else v = (s == trump ? -5 : 0) - r;
      } else {
        v = -r;
      }
    } else {
      int w = beats(c, best), partner = (cmask >> bseat & 1) == counted;
      // Better still if it holds up, or partner can take over.
      if (!nullo && k < size - 1) {
        int bc = w ? c : best, bs = w ? seat : bseat, a = next_seat(seat), over = can_beat(a, led, bc);
        if ((cmask >> bs & 1) == counted) {
          if (!over) more = 30;
        } else if (k == 1) {
          int p = next_seat(a);
          if (can_beat(p, led, best)) more = 30;
        }
      }
      if (nullo) v = counted ? (w ? -r : 50 + r + (s == 4 ? 50 : 0)) : (w ? -r : 20 - r);
      else v = w ? (partner ? -20 - r : 60 - r - (s == trump ? 5 : 0)) : -r - (s == trump ? 20 : 0);
    }
    v += more;
    int i = n++;
    while (i && scores[i - 1] < v) {
      scores[i] = scores[i - 1];
      moves[i] = moves[i - 1];
      i--;
    }
    scores[i] = v;
    moves[i] = c;
  }
  for (int i = 0; i < n; i++) {
    int c = moves[i], choices = k == 0 && c == JOKER ? 4 : 1, r = 0;
    H[seat] ^= 1ull << c;
    // A led joker names the suit the others follow.
    for (int q = 0; q < choices; q++) {
      int l = k ? led : c == JOKER ? q : suit_of(c);
      r = after(seat, k, l, best, bseat, trick, c, need, left);
      if (r == wants) break;
    }
    H[seat] ^= 1ull << c;
    if (r == wants) return wants;
  }
  return !wants;
}

static int inside(int c) {
  if (c == 44) return trump < 4 ? 13 * trump + 12 : JOKER;
  int s = c / 11, r = c % 11;
  if (trump < 4 && r == 7) {
    if (s == trump) return 13 * trump + 11;
    if (s == (trump ^ 3)) return 13 * trump + 10;
  }
  if (s == trump && r > 7) return 13 * s + r - 1;
  return 13 * s + r;
}

// input: 0-44 who holds each card (0-3, or anything else for out of play),
//   45 trump (4 for none), 46 the seat sitting out (or 9), 47 nullo,
//   48 the counted side as bits, 49 the leader, 50 cards played to the trick,
//   51-53 those cards, 54 the suit led, 55 tricks left with this one, 56 mode.
// mode 0, at the start of a trick: returns the tricks the counted side takes.
// mode 1: output[c] is that after the seat to move plays card c, or -1 if it
//   can't. For a joker led without trump, output[45 + suit] is by suit named.
int run(void) {
  if (!ready) prepare();
  if (++generation == 0) generation = 1;
  trump = input[45];
  out = input[46];
  nullo = input[47];
  cmask = input[48];
  size = out < 4 ? 3 : 4;
  for (int s = 0; s < 4; s++) H[s] = 0;
  for (int c = 0; c < 45; c++)
    if (input[c] >= 0 && input[c] < 4 && input[c] != out) H[input[c]] |= 1ull << inside(c);
  int leader = input[49], k = input[50], led = input[54], left = input[55];
  if (input[56] == 0) {
    int lo = 0, hi = left;
    while (lo < hi) {
      int mid = (lo + hi + 1) / 2;
      if (start(leader, mid, left)) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }
  for (int i = 0; i < 49; i++) output[i] = -1;
  u64 trick = 0;
  int seat = leader, best = -1, bseat = -1;
  for (int i = 0; i < k; i++) {
    int c = inside(input[51 + i]);
    if (i == 0 || beats(c, best)) {
      best = c;
      bseat = seat;
    }
    trick |= 1ull << c;
    seat = next_seat(seat);
  }
  u64 hand = H[seat], legal = hand;
  if (k && (hand & SM(led))) legal = hand & SM(led);
  u64 in_play = H[0] | H[1] | H[2] | H[3] | trick;
  int by_card[53], guess = left / 2;
  while (legal) {
    int c = top_of(legal);
    legal ^= 1ull << c;
    u64 higher = in_play & SM(suit_of(c)) & ~((2ull << c) - 1);
    if (higher && (hand >> __builtin_ctzll(higher) & 1)) {
      by_card[c] = by_card[__builtin_ctzll(higher)];
      continue;
    }
    H[seat] ^= 1ull << c;
    int choices = k == 0 && c == JOKER ? 4 : 1;
    for (int q = 0; q < choices; q++) {
      int l = k ? led : c == JOKER ? q : suit_of(c);
      int v = guess;  // walk from the last card's value, usually right or close
      if (after(seat, k, l, best, bseat, trick, c, v, left))
        while (v < left && after(seat, k, l, best, bseat, trick, c, v + 1, left)) v++;
      else
        do v--; while (!after(seat, k, l, best, bseat, trick, c, v, left));
      guess = v;
      by_card[c] = v;
      if (choices > 1) output[45 + q] = v;
    }
    H[seat] ^= 1ull << c;
  }
  for (int c = 0; c < 45; c++)
    if (input[c] == seat) {
      int in = inside(c);
      if (!k || !(hand & SM(led)) || suit_of(in) == led) output[c] = by_card[in];
    }
  return seat;
}
