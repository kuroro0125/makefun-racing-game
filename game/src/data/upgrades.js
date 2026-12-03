// DUSKLINE GRAND PRIX — upgrade data.
// Four upgrade lines, four levels each. Bonuses stack additively on the
// base car stats: topSpeedBonus in km/h, the rest as 0..1 rating deltas.
// Costs are in championship credits and escalate per level.

export const UPGRADES = [
  {
    id: 'engine',
    name: 'Engine',
    levels: [
      {
        cost: 250,
        topSpeedBonus: 8,
        accelBonus: 0.02,
        gripBonus: 0,
        driftBonus: 0,
        blurb: 'A freer-flowing exhaust and a remapped tune. The straight feels shorter already.',
      },
      {
        cost: 550,
        topSpeedBonus: 9,
        accelBonus: 0.03,
        gripBonus: 0,
        driftBonus: 0,
        blurb: 'Forged internals and a bigger intake. It pulls harder all the way to the redline.',
      },
      {
        cost: 1000,
        topSpeedBonus: 10,
        accelBonus: 0.03,
        gripBonus: 0,
        driftBonus: 0,
        blurb: 'A race cam and lighter flywheel. The engine wakes up the moment you touch the pedal.',
      },
      {
        cost: 1800,
        topSpeedBonus: 12,
        accelBonus: 0.04,
        gripBonus: 0,
        driftBonus: 0,
        blurb: 'A full works-spec rebuild. Sunset blurs past the windows now.',
      },
    ],
  },
  {
    id: 'tires',
    name: 'Tires',
    levels: [
      {
        cost: 200,
        topSpeedBonus: 0,
        accelBonus: 0.01,
        gripBonus: 0.05,
        driftBonus: 0.02,
        blurb: 'Soft-compound rubber. The car finally trusts its own tires.',
      },
      {
        cost: 450,
        topSpeedBonus: 0,
        accelBonus: 0.01,
        gripBonus: 0.05,
        driftBonus: 0.02,
        blurb: 'Wider rears and a stickier tread. Corner speeds climb without asking.',
      },
      {
        cost: 850,
        topSpeedBonus: 0,
        accelBonus: 0.02,
        gripBonus: 0.06,
        driftBonus: 0.03,
        blurb: 'Slicks with a warm-up cycle that actually works. Grip you can lean on.',
      },
      {
        cost: 1500,
        topSpeedBonus: 0,
        accelBonus: 0.02,
        gripBonus: 0.06,
        driftBonus: 0.03,
        blurb: 'Hand-cut race rubber, balanced corner by corner. The car feels glued to the dusk.',
      },
    ],
  },
  {
    id: 'aero',
    name: 'Aero',
    levels: [
      {
        cost: 220,
        topSpeedBonus: 4,
        accelBonus: 0,
        gripBonus: 0.03,
        driftBonus: -0.01,
        blurb: 'A front splitter and a ducktail spoiler. The nose stops wandering at speed.',
      },
      {
        cost: 500,
        topSpeedBonus: 5,
        accelBonus: 0,
        gripBonus: 0.03,
        driftBonus: -0.01,
        blurb: 'A proper rear wing and flat floor. Downforce you can feel in your shoulders.',
      },
      {
        cost: 950,
        topSpeedBonus: 6,
        accelBonus: 0,
        gripBonus: 0.04,
        driftBonus: -0.02,
        blurb: 'Canards, diffuser, and a wing tuned for each track. The air starts working for you.',
      },
      {
        cost: 1700,
        topSpeedBonus: 7,
        accelBonus: 0,
        gripBonus: 0.04,
        driftBonus: -0.02,
        blurb: 'A full aero package, wind-tunnel honest. Corners taken flat that used to need a lift.',
      },
    ],
  },
  {
    id: 'brakes',
    name: 'Brakes',
    levels: [
      {
        cost: 180,
        topSpeedBonus: 0,
        accelBonus: 0.01,
        gripBonus: 0.02,
        driftBonus: 0.01,
        blurb: 'Better pads and fresh fluid. The pedal stops feeling like a suggestion.',
      },
      {
        cost: 400,
        topSpeedBonus: 0,
        accelBonus: 0.01,
        gripBonus: 0.02,
        driftBonus: 0.01,
        blurb: 'Larger discs and braided lines. Brake later, every single lap.',
      },
      {
        cost: 750,
        topSpeedBonus: 0,
        accelBonus: 0.02,
        gripBonus: 0.03,
        driftBonus: 0.02,
        blurb: 'Two-piece rotors with cooling ducts. Fade becomes something other drivers worry about.',
      },
      {
        cost: 1300,
        topSpeedBonus: 0,
        accelBonus: 0.02,
        gripBonus: 0.03,
        driftBonus: 0.02,
        blurb: 'A full race brake kit. The braking zone shrinks to a dot on the horizon.',
      },
    ],
  },
];
