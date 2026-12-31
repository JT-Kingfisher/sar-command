/* =======================================================
   STATIC RADIO, WEATHER & DEBRIEF NARRATIVE POOLS
   ======================================================= */

// Phase 4.7: Grounded first-person radio stories when a patient is located in the field
export const PATIENT_LOCATED_STORIES = {
  walking: [
    ({ patient, condition, quad }) => `IC, I have eyes on ${patient} in ${quad}! ${condition} — they're shaken up, but able to walk out with an escort.`,
    ({ patient, condition, quad }) => `Good news from ${quad} — found ${patient} alive and alert (${condition}). They can hike out slow if I keep pace with them.`,
    ({ patient, condition, quad }) => `Subject located in ${quad}! ${patient} is presenting with ${condition}. Ready for a walking escort back to the Trailhead.`
  ],
  assisted: [
    ({ patient, condition, quad }) => `IC, I found ${patient} in ${quad} (${condition}). They can't bear full weight alone — need an assisted walk out, or a second set of hands.`,
    ({ patient, condition, quad }) => `Contact in ${quad}! ${patient} is conscious but hurting bad (${condition}). Moving slow—team assist would really help on the way back.`,
    ({ patient, condition, quad }) => `Located ${patient} off the line in ${quad}. Dealing with ${condition}, so this will be an assisted carry back to the Trailhead.`
  ],
  litter: [
    ({ patient, condition, quad }) => `IC, urgent find in ${quad}! Located ${patient} — ${condition}. Non-ambulatory, we need a full litter carry back to Trailhead EMS!`,
    ({ patient, condition, quad }) => `Got ${patient} stabilized in ${quad} (${condition}). They cannot walk at all — recommend extra hands for a litter team ASAP.`,
    ({ patient, condition, quad }) => `Patient contact in ${quad}! ${patient} is critical with ${condition}. Packaging for a full litter evacuation — every minute counts.`
  ]
};

// NOAA All Hazards Weather Bulletins keyed by WEATHER_TYPES[].id
export const NOAA_WEATHER_BULLETINS = {
  clear: {
    statusLabel: 'WEATHER UPDATE',
    statusTone: 'sky',
    buildBody: (loc) => `Affected Area: ${loc} backcountry corridor. High-pressure ridge building across the sector. Cloud cover breaking with unrestricted visibility, calm winds, and dry trail conditions expected through the operational period.`
  },
  rain: {
    statusLabel: 'WEATHER ADVISORY',
    statusTone: 'sky',
    buildBody: (loc) => `Affected Area: ${loc} backcountry corridor. Steady light rainfall moving across local drainages and trail networks. Wet rock, slick roots, and muddy footing will slow crew movement across the search area.`
  },
  fog: {
    statusLabel: 'WEATHER ADVISORY',
    statusTone: 'sky',
    buildBody: (loc) => `Affected Area: ${loc} backcountry corridor. Dense Fog Advisory in effect. Visibility dropping rapidly as thick fog settles into the valley and timber stands, restricting visual sweep range for ground teams.`
  },
  wind: {
    statusLabel: 'WEATHER WARNING',
    statusTone: 'amber',
    buildBody: (loc) => `Affected Area: ${loc} backcountry corridor. Wind Advisory in effect. Strong ridge gusts and erratic crosswinds developing across exposed terrain. Watch for falling limbs, blowing debris, and elevated footing hazards.`
  },
  storm: {
    statusLabel: 'SEVERE WEATHER',
    statusTone: 'amber',
    buildBody: (loc) => `Affected Area: ${loc} backcountry corridor. Severe Thunderstorm Warning in effect. Heavy downpours, gusty outflow winds, and reduced visibility sweeping the backcountry. Expect slowed travel, degraded search coverage, and elevated field risk.`
  }
};

export const RADIO_PULLOUT_STORIES = {
  injuries: {
    low: [
      (q) => `Tripped over a hidden root in ${q} and cut my arm open pretty good—bleeding too much to keep searching. Leaving the field now.`,
      (q) => `Stepped right into a yellowjacket nest in ${q} and took a nasty bee sting. Swelling up fast—heading back to base.`,
      (q) => `Tweaked my knee stepping off a wet log in ${q}. Can't put real weight on it—pulling out for the rest of this mission.`,
      (q) => `Took a bad cut on my leg from jagged brush in ${q}. Got gauze wrapped around it, but I'm hobbling back out now.`,
      (q) => `Heat exhaustion is hitting me hard in ${q}—feeling dizzy. Pulling myself from the field before I become a second patient.`,
      {
        standard: `Hey IC, I stepped right into a ground yellowjacket nest in the deadfall and took at least six stings. My hand is swelling up fast—pulling out.`,
        mature: `Oh, SHIT—yellowjackets! I stepped straight into a ground nest and they lit me up! Swelling up fast, IC, I'm bailing out.`
      },
      {
        standard: `IC, a dead pine branch snapped back and caught me right above the eyebrow. Bleeding pretty good—wrapping gauze on it and heading out.`,
        mature: `SON OF A BITCH! Took a dead branch right across the forehead and I'm bleeding into my fucking eyes. Wrapping it up and pulling out, IC.`
      },
      {
        standard: `Hey IC, both calves just locked up solid on this climb and my head is pounding. Burned through my water too fast—headed down to TH.`,
        mature: `Ugh, screw this hill—both calves just seized up like bricks and my head is splitting. I'm cooked, IC, heading down.`
      },
      {
        standard: `Hey IC, the sole just tore clean off my left boot and my heel is torn up raw. I'm barely making half speed—limping back to the trucks.`,
        mature: `You've gotta be shitting me—the sole just ripped clean off my boot and my heel is hamburger. Limping back to the trailhead, IC.`
      }
    ],
    medium: [
      (q) => `Slipped on loose scree in ${q} and twisted my ankle pretty bad. I can barely limp—sorry IC, I'm out for this search.`,
      (q) => `Nasty bee sting reaction out here in ${q}—popped my antihistamine, but medical protocol says I have to pull out right now.`,
      (q) => `Took a hard spill over wet deadfall in ${q} and wrenched my shoulder. Can't safely keep searching—heading back to base.`,
      (q) => `Bad cut on my leg from a sharp rock shelf in ${q}. Pressure bandage is holding, but I need stitches—leaving the field now.`,
      (q) => `Heat exhaustion caught up to me climbing through ${q}. Cramping up bad and lightheaded—RTB to recover.`,
      {
        standard: `IC, I lost my footing on wet moss crossing the creek and slammed my knee on a boulder. I'm soaked and limping—heading back to TH.`,
        mature: `GODDAMMIT! Slipped on wet river rock and smashed my knee straight into a boulder. Freezing my ass off and limping—RTB.`
      },
      {
        standard: `Hey IC, my foot punched through a rotten log and twisted my knee sideways. It's locking up every time I step—gotta call my search here.`,
        mature: `AH, FUCK—my boot went straight through a rotten log and wrecked my knee. It's locking up on me, IC, I'm done for the day.`
      },
      {
        standard: `IC, caught an old rusted fence line hidden in the blackberries and sliced my forearm open. Putting pressure on it and walking out for stitches.`,
        mature: `WHAT THE HELL—there's rusted barbed wire buried in these brush piles and it sliced my arm open. Wrapping it and heading for stitches. Fucking inbred rednecks.`
      },
      {
        standard: `IC, caught my toe on a hidden root and broke my fall with my right hand. Wrist is already throbbing and bruising—can't scramble safely anymore.`,
        mature: `CRAP—tripped on a damn root and jammed my wrist catching myself. It's already turning purple, IC, I'm heading back.`
      },
      {
        standard: `IC, a wind shift pushed heavy smoke straight into my gully and I can't stop coughing. Eyes are watering too bad to see—backing out to TH.`,
        mature: `Coughing my damn lungs out over here—wind dumped thick smoke right on top of me and I can't see shit. Pulling out, IC.`
      }
    ],
    high: [
      (q) => `Broke my ankle coming down a steep drop in ${q}—sorry IC, I can't continue searching on this mission. Self-evacuating to trailhead.`,
      (q) => `Lost footing on the slope in ${q} and took a bad tumble—pretty sure I cracked a rib. I'm sidelined, heading out slow.`,
      (q) => `Slipped on slick rock in ${q} and dislocated my shoulder. Can't scramble safely like this—RTB immediately.`,
      (q) => `Rockslide clipped my shin in ${q}, pretty sure it's fractured. Sorry IC, I'm out for the rest of the search.`,
      (q) => `Slammed my head on a low overhang in ${q}—seeing stars, definitely a mild concussion. Pulling out per safety protocol.`,
      {
        standard: `IC, my boot rolled hard on loose scree and I heard a loud pop in my ankle. I can't put weight on it—need to limp back to the trailhead.`,
        mature: `FUCK! IC, I just snapped my ankle on this loose scree! Zero chance I'm walking this ridge—calling it and hobbling out.`
      },
      {
        standard: `IC, the slope gave way under me and I slid twenty feet down shale. Palms and elbows are chewed up raw—need to patch up back at TH.`,
        mature: `SHIT, IC—the whole damn slope gave out and I cheese-grated twenty feet down shale. Hands are shredded, heading back.`
      },
      {
        standard: `IC, stood up too fast under a low rock ledge and rang my bell pretty hard. Feeling dizzy and seeing spots—pulling out to play it safe.`,
        mature: `DAMMIT, just cracked my skull on a low rock overhang. Seeing stars over here, IC—no way I'm staying out like this.`
      }
    ]
  },
  funny: [
    {
      gender: 'male',
      build: (q) => `Hey IC, my wife just went into labor—I gotta go be a father! Leaving ${q} at a full sprint!`
    },
    {
      gender: 'male',
      build: (q) => `My Wi-Fi just went down and my girlfriend can't reset the router—heading back from ${q}, sorry IC.`
    },
    {
      gender: 'female',
      build: (q) => `My Wi-Fi just went down and my boyfriend can't reset the router—heading back from ${q}, sorry IC.`
    },
    {
      gender: 'female',
      build: (q) => `Hey IC, my husband just called—he locked himself out on the porch with the toddler inside. Heading back from ${q}!`
    },
    {
      gender: 'neutral',
      build: (q) => `Uh, IC? Neighbor just called—my golden retriever figured out how to open the fridge again. Gotta run from ${q}!`
    },
    {
      gender: 'neutral',
      build: (q) => `Sorry IC, I just realized I left my slow-cooker chili on high with the lid off. Pulling out of ${q} before I start a house fire.`
    },
    {
      gender: 'neutral',
      build: (q) => `Hey IC, my landlord just texted that the plumber showed up three hours early. I have to bail from ${q}!`
    },
    {
      gender: 'neutral',
      build: (q) => `Bad news IC—my lucky search boot just split clean in half in ${q}. I'm basically barefoot out here, heading back.`
    },
    {
      gender: 'neutral',
      build: (q) => `IC, my kid just locked themselves in the bathroom with a permanent marker and the dog. Emergency RTB from ${q}, sorry!`
    },
    {
      gender: 'neutral',
      build: (q) => `Sorry IC, my roommate just texted that the dog swallowed my spare truck keys—I have to head back from ${q} before dark.`
    },
    {
      gender: 'neutral',
      build: () => `Hey IC, my neighbor just texted that my goats broke the fence and are eating the mayor's prize hydrangeas. I gotta go wrangle them before I get fined!`,
      matureBuild: () => `Hey IC, my damn goats broke the fence again and they're tearing up the mayor's yard. If I don't go grab them right now, he's gonna rip me a new one!`
    },
    {
      gender: 'neutral',
      build: () => `IC, I just realized I left a pot roast on high and forgot to turn the burner down before dispatch. Gotta run home before the fire department gets a second call.`,
      matureBuild: () => `I forgot my damn roast! I'm over this mission anyways. Peace out loser!`
    },
    {
      gender: 'male',
      build: () => `Hey IC, my wife just called—our golden retriever ate an entire loaf of bread, plastic bag and all. I gotta meet her at the vet clinic.`,
      matureBuild: () => `IC, my damn dog just swallowed a whole loaf of bread—plastic bag and all. Wife's freaking out, I gotta get to the vet.`
    },
    {
      gender: 'neutral',
      build: () => `Uh, IC? My manager at the hardware store just reminded me I'm the only one with the keys to lock up tonight. Gotta head back or I'm out of a job.`,
      matureBuild: () => `Fuck you, fuck my boss, fuck my life, I hope everyone gets fucked in the ass.`
    },
    {
      gender: 'female',
      build: () => `IC, my husband stepped onto the porch in his bathrobe to grab the mail and locked himself out in the cold. I'm the only one with a spare key—sorry!`,
      matureBuild: () => `IC, my dumbass husband locked himself on the porch in a bathrobe and I've got the only spare key. Gotta go rescue him before he freezes.`
    },
    {
      gender: 'neutral',
      build: () => `Hey IC, the babysitter just sent a photo—my three-year-old found a permanent marker and redecorated the dog and the drywall. Gotta go handle containment at home.`
    },
    {
      gender: 'neutral',
      build: () => `IC, I think I left my headlights on in the trailhead lot and my battery is already hanging on by a thread. Gonna hustle back before I'm stranded out here.`
    },
    {
      gender: 'neutral',
      build: () => `Hey IC, remember that breakfast burrito I grabbed at the Exxon on the way to HQ? Yeah, bad tactical decision—I need a real restroom immediately.`,
      matureBuild: () => `IC, that gas station burrito I ate before roll call is staging a full-scale mutiny. I need a real toilet RIGHT NOW—I'm out!`
    },
    {
      gender: 'neutral',
      build: () => `IC, my buddy at the diner says the tow truck is eyeing my pickup because I parked in the loading zone when the pager went off. Gotta go move it!`
    },
    {
      gender: 'neutral',
      build: () => `Hey IC, my phone just pinged a water-leak alarm from the basement sump pump. If I don't go bail it out now, my garage is turning into a trout pond.`,
      matureBuild: () => `Shit, IC—my basement water alarm is blowing up my phone. If I don't get home and kick the sump pump, I'm losing my whole workshop.`
    },
    {
      gender: 'neutral',
      build: () => `IC, my mother-in-law just pulled into my driveway two hours early and the house looks like a tornado hit it. If I don't go help my spouse, I'm sleeping in the shed.`
    },
    {
      gender: 'neutral',
      build: () => `Hey IC, coach just called—apparently I was on carpool duty today and my kid is still standing by the bleachers. Gotta sprint back to town!`
    }
  ]
};

// IC Pull-Out Response Lines (Standard + Mature Variants with 430px-safe Pause / Resume button labels)
export const RADIO_IC_PULLOUT_RESPONSES = {
  standard: [
    {
      pauseLabel: 'Copy (Pause)',
      resumeLabel: 'Copy — Resume',
      fullLine: 'Copy. Head back safely.'
    },
    {
      pauseLabel: 'Copy — RTB',
      resumeLabel: 'RTB — Resume',
      fullLine: 'Understood — mark yourself RTB.'
    },
    {
      pauseLabel: 'Roger (Pause)',
      resumeLabel: 'Roger — Resume',
      fullLine: 'Roger that. Keep your radio on until you hit pavement.'
    },
    {
      pauseLabel: 'Copy (Pause)',
      resumeLabel: 'Copy — Resume',
      fullLine: "Copy, we'll adjust the grid."
    }
  ],
  mature: [
    {
      pauseLabel: 'DAMMIT! (Pause)',
      resumeLabel: 'DAMMIT! — Resume',
      fullLine: 'DAMMIT! Fine — head back.'
    },
    {
      pauseLabel: 'COME ON! (Pause)',
      resumeLabel: 'COME ON! — Resume',
      fullLine: 'COME ON! Are you kidding me right now? Copy, RTB.'
    },
    {
      pauseLabel: 'SERIOUSLY? (Pause)',
      resumeLabel: 'SERIOUSLY? — Resume',
      fullLine: 'SERIOUSLY?! Alright, go handle it.'
    },
    {
      pauseLabel: 'UGH, COPY (Pause)',
      resumeLabel: 'UGH — Resume',
      fullLine: 'FOR CRYING OUT LOUD... Copy, watch your step heading out.'
    },
    {
      pauseLabel: 'UNBELIEVABLE (Hold)',
      resumeLabel: 'RTB! — Resume',
      fullLine: 'UNBELIEVABLE. Copy that, get back to TH.'
    }
  ]
};

// Trailhead Arrival Setbacks (75% Funny/Personal Excuses vs. 25% Minor Trailhead Injuries)
export const RADIO_TRAILHEAD_PULLOUTS = {
  funny: [
    {
      gender: 'neutral',
      build: () => `Uh, IC... I just unpacked at the Trailhead and realized I left my hiking boots back at the shack—I'm wearing flip-flops. Heading back!`
    },
    {
      gender: 'neutral',
      build: () => `Sorry IC, my truck battery just died in the Trailhead lot because I left the dome light on all morning. Gotta deal with a jump-start.`
    },
    {
      gender: 'neutral',
      build: () => `Bad news at the Trailhead, IC — I just locked my keys and my gear bag inside the rig. Waiting on a locksmith, I'm out for this call.`
    }
  ],
  injuries: [
    () => `Stepped out of the rig onto loose gravel at the Trailhead and rolled my ankle hard — can't hike in like this, heading back to base.`,
    () => `Slammed my fingers in the truck tailgate unloading packs at the Trailhead — swelling up fast, I have to pull out and ice it.`,
    () => `Tweaked my lower back hoisting a gear crate off the bumper at the Trailhead. Sorry IC, I can't take the trail today.`
  ]
};

// Trailhead Witness & Register Check First-Person Radio Reports (+1 Good Lead / 0 Dead End / -1 Misleading Tip)
export const TH_INTEL_STORIES = {
  plus: [
    ({ quad }) => `IC, I matched a clear entry in the Trailhead register — looks like our subject headed toward ${quad}.`,
    ({ quad }) => `IC, I just spoke with day hikers coming off the trail who gave a solid sighting near ${quad}.`,
    ({ quad }) => `Found a backcountry itinerary note on the subject's parked dashboard — narrowing our lead to ${quad}.`,
    ({ quad }) => `Cross-referenced parking permits with an outbound trail runner's report — pointing us toward ${quad}.`,
    ({ quad }) => `Spoke with a camper at the Trailhead kiosk who saw them take the fork toward ${quad}.`,
    () => `Talked to an early-morning jogger in the lot—they saw someone matching the subject's jacket heading up the fork about two hours ago.`,
    () => `Checked the vehicle plates against the trail register and spotted a folded topo map on the dash with a circled ridge. Narrowing the search zone now.`
  ],
  zero: [
    () => `Checked the Trailhead register, IC, but rain smudged the latest pages — couldn't pull any new leads.`,
    () => `Waited by the Trailhead kiosk for the full check, but nobody came off the trail — no new intel to report.`,
    () => `Interviewed two passing hiking groups at the Trailhead, but neither saw anyone matching the subject's description.`,
    () => `Reviewed the sign-in logbook, IC, but the handwriting was too faded to confirm a direction.`,
    () => `Swept the Trailhead parking permits and notice board — turned up no fresh leads out here.`,
    () => `Canvassed three hikers coming off the loop, IC—nobody saw a thing and the trail register hasn't been signed since Tuesday.`,
    () => `Walked the parking area and checked the bulletin board notes, but the lot's empty and the rain washed out every track near the kiosk.`
  ],
  minus: [
    ({ quad }) => `Bad news, IC — a tourist's tip mixed up East and West, so our bearing just got muddied (new estimate: ${quad}).`,
    ({ quad }) => `Realized I misread an older date in the Trailhead sign-in log — that earlier lead isn't solid (shifting to ${quad}).`,
    ({ quad }) => `Turns out the witness sighting was a different hiker in a matching jacket — losing confidence on the sector (${quad}).`,
    ({ quad }) => `Double-checked a rushed hiker interview and caught a wrong trail-junction name — widening our search estimate (${quad}).`,
    ({ quad }) => `A secondhand parking-lot rumor didn't hold up under verification — our intel picture just got blurrier (${quad}).`,
    () => `A camper swore they heard shouting near the creek, IC, but it turned out to be teenagers with a Bluetooth speaker. We were chasing a ghost—re-evaluating leads.`,
    () => `Wait—the signature we were going off in the logbook is from last weekend's hike, not today. Bad starting intel, IC; widening the grid back out.`
  ]
};


// Field Clue Discovery & Cold-Lead Story Pools (moved verbatim from engine.js)
export const RADIO_CLUE_STORIES = {
  cold: [
    ({ tileLabel }) => `Searched ${tileLabel}, trail went cold and tracks washed out. Re-evaluating leads now.`,
    ({ tileLabel }) => `Nothing in ${tileLabel}—wind scattered whatever sign was here. That lead didn't pan out.`,
    ({ tileLabel }) => `Cleared ${tileLabel} with no sign; earlier report may have been a false sighting.`
  ],
  found: [
    ({ tileLabel, dir, prox }) => `Searched ${tileLabel} and heard shouting coming from the ${dir}—${prox}!`,
    ({ tileLabel, dir, prox }) => `Found fresh boot prints leaving ${tileLabel} heading ${dir} (${prox}).`,
    ({ tileLabel, dir, prox }) => `Spotted a torn jacket snag in ${tileLabel} and heard a whistle to the ${dir}—${prox}!`,
    ({ tileLabel, dir, prox }) => `Cleared ${tileLabel}; picked up a faint SOS call echoing from the ${dir}, ${prox}.`
  ]
};

// Appended Field Clue Discovery Lines (combined with existing clueLines in engine.js)
export const RADIO_CLUE_EXTRA_FOUND = [
  ({ tileLabel, dir }) => `Cleared ${tileLabel} — spotted a crushed energy bar wrapper and fresh boot tread pressing ${dir}.`,
  ({ tileLabel, dir }) => `No subject in ${tileLabel}, IC, but I caught a faint whistle echo bouncing from the ${dir} side.`,
  ({ tileLabel, dir }) => `Found a dropped beanie snagged on a low hemlock branch in ${tileLabel}; disturbed pine needles trail off ${dir}.`,
  ({ tileLabel, dir }) => `Nothing in ${tileLabel}, though a fresh trekking pole scuff in the mud points straight ${dir}.`,
  ({ tileLabel, dir }) => `Swept ${tileLabel} clean, IC — spotted a dog's paw prints next to hiking boots cutting ${dir} off the main path.`,
  ({ tileLabel, dir }) => `No visual in ${tileLabel}, but I found a hastily stacked rock cairn on the outcrop facing ${dir}.`
];

// Arrival Radio Check-In Transmission Pools (Fresh vs. Tired/Fatigued)
export const RADIO_ARRIVAL_STORIES = {
  fresh: [
    (q) => `IC, I'm on sector at ${q} and feeling fresh. Ready to begin sweeping on your mark.`,
    (q) => `Arrived at ${q}—good footing and clear sightlines. Standing by to start the grid search.`,
    (q) => `Copy IC, boots are on the ground in ${q}. Pack's secure—want me to start sweeping now?`,
    (q) => `Made it into ${q} ahead of schedule. Ready to comb the quadrant whenever you give the word.`,
    (q) => `On position in ${q}, IC. Eyes sharp and radio clear—awaiting search orders.`,
    (q) => `On site at ${q}, IC — standing by for search clearance.`,
    (q) => `Reached ${q} and caught my breath — ready to sweep on your word.`,
    (q) => `Checking in from ${q}; visibility looks decent. Say when to start.`,
    (q) => `Arrived at ${q} perimeter — awaiting green light to grid-search.`,
    (q) => `Boots on the ground in ${q}, IC. Ready to begin sweep.`,
    (q) => `Made it into ${q} — holding position for orders.`
  ],
  tired: [
    (q) => `Made it to ${q}, IC... legs are burning from that push. Could really use a quick breather before I sweep.`,
    (q) => `On sector at ${q}, catching my breath—stamina's getting pretty low. Want me to rest up or push right in?`,
    (q) => `Reached ${q}, IC. I'm dragging a bit after that hike—a 20-minute rest or full break would sharpen my sweep.`,
    (q) => `In position at ${q}, running low on gas. I can search now if it's urgent, or take a rest first—your call, IC.`
  ]
};

// Sector Cleared — No Sign of Subject Radio Log Pool (existing baseline + appended variety)
export const RADIO_SECTOR_CLEARED_LOGS = [
  (q) => `Cleared ${q} — no sign of subject.`,
  (q) => `Cleared ${q} — all quiet, no sign of subject.`,
  (q) => `Finished sweeping ${q}; nothing turned up.`,
  (q) => `${q} is clean, IC — zero tracks or gear.`,
  (q) => `Grid search complete in ${q} — negative contact.`,
  (q) => `Wrapped up ${q}; checked every hollow and rock pile, nothing.`,
  (q) => `${q} cleared — moving on whenever you're ready.`,
  (q) => `No luck in ${q}, IC. Marking sector clear.`,
  (q) => `Completed sweep of ${q} — empty timber, no subject.`
];

// Weather & Night Ops Atmosphere Cues (paired alongside mechanical modifier tags)
export const WEATHER_ATMOSPHERE_CUES = {
  clear: [
    'Skies are opening up over the valley — crisp air and long sightlines across the ridgeline.',
    'Clear conditions holding steady; footing is dry and radio reception is loud and clear.'
  ],
  rain: [
    'Steady drizzle rolling in across the pines — rocks and roots are starting to turn slick.',
    "Light rain tapping through the canopy; visibility's still decent, just watch the wet slopes."
  ],
  fog: [
    'Heavy fog bank just settled into the hollows — hard to see past twenty yards out here.',
    'Low clouds swallowed the ridgeline; teams are relying on compasses and tight call-outs.'
  ],
  wind: [
    'Strong gusts roaring through the ridge timber — watch for falling limbs and muffled calls.',
    'Wind is howling across the exposed slopes, making it tough to hear whistles or shouts.'
  ],
  storm: [
    'Squall line just slammed the valley — driving rain, slick rock, and brutal visibility.',
    "Storm's picking up fast, IC — creeks are rising and the wind is cutting straight through rain gear."
  ],
  night: [
    "Sun's down and temperatures are dropping — headlamp beams are cutting through the dark timber.",
    'Pitch black under the canopy out here; keeping eyes on reflective markers and footing.',
    "Night air's biting cold now, IC — sound carries farther, but every root is a trip hazard."
  ]
};

// Cause-Aware Agency Administrator Review Message Pools (Phase 1)
export const AGENCY_ADMIN_REVIEWS = {
  first_mission_pass: [
    ({ townName, location }) => `Good work bringing your first call home cleanly at ${location}. Do not get comfortable—that was a straightforward starter call, and real county emergencies in ${townName} will only get tougher from here.`,
    ({ townName }) => `You handled your opening call smoothly, Commander. Take the win, put those funds to work, and stay sharp—${townName} calls get much harsher, faster, and riskier from this point on.`,
    ({ townName, repType }) => `Nice start on a textbook ${repType} call. Consider this your warm-up; the county dispatch board is opening up to full emergencies now, and they will test every responder you have in ${townName}.`
  ],
  first_mission_fail: [
    ({ townName, location }) => `That call at ${location} was one of the easiest assignments you will ever see, and we still lost the subject. Take this as a blunt wake-up call—county emergencies in ${townName} will only get harder from here.`,
    ({ townName }) => `Failing your very first starter call does not inspire confidence at the county office. Operations in ${townName} are about to get significantly tougher, so tighten your routing and field safety immediately.`,
    ({ townName, repType }) => `A ${repType} call with strong starting intel should have been an easy win. Real backcountry disasters in ${townName} will be far less forgiving—do not let this become a pattern.`
  ],
  full_success: [
    ({ townName, totalPatients, repType }) => totalPatients > 1
      ? `Outstanding multi-casualty coordination out there. Getting all ${totalPatients} subjects out alive on a ${repType} call reflects well on the entire ${townName} unit.`
      : `Clean extraction and decisive field dispatch. The county board is taking notice of how reliably ${townName} SAR closes out calls.`,
    ({ townName, location }) => `Well executed at ${location}. Fast mobilization, disciplined grid coverage, and everyone came home upright—that is the standard we expect in ${townName}.`,
    ({ townName, totalPatients }) => totalPatients > 1
      ? `Pulling ${totalPatients} patients off that ridge before their survival windows closed took real command judgment. Keep setting the pace for ${townName}.`
      : `Solid work from start to finish. Your crew stayed ahead of the clock and delivered a textbook rescue for ${townName}.`,
    ({ townName, repType }) => `Strong response on that ${repType} incident. Results like this make it much easier to defend ${townName} SAR's funding at county meetings.`
  ],
  streak_broken: [
    ({ townName, previousStreak }) => `That is the turnaround ${townName} needed. Breaking a ${previousStreak}-mission losing streak with a clean rescue restores real confidence in your command.`,
    ({ townName }) => `Relief across the county office today. You stopped the slide, steadied the roster, and reminded ${townName} what this unit is capable of.`,
    ({ townName, location }) => `About time we had good news out of ${location}. That rescue clears your standing with the Agency—do not let ${townName} slip back into old habits.`
  ],
  partial_success: [
    ({ townName, rescuedCount, totalPatients, extractionLosses = 0 }) => extractionLosses > 0
      ? `You brought ${rescuedCount} of ${totalPatients} home, though losing a located patient during extraction hurts. Keep litter teams ready and watch your stamina before the next multi-casualty call in ${townName}—no strike added.`
      : `You brought ${rescuedCount} of ${totalPatients} home, and those families owe your crew everything. Still, losing anyone in ${townName}'s sector means we need tighter dispatch discipline—no strike added, consider this an operational caution.`,
    ({ townName, location, extractionLosses = 0 }) => extractionLosses > 0
      ? `Saving lives at ${location} kept this from becoming a formal failure, but a located subject still expired before reaching Trailhead EMS. Build stronger carry support for ${townName}.`
      : `Saving lives at ${location} kept this from becoming a formal failure, but a partial extraction is never the goal. Tighten your routing and intel work before the next multi-casualty call in ${townName}.`,
    ({ townName, rescuedCount, totalPatients }) => `Mixed marks on this file: ${rescuedCount} saved out of ${totalPatients}. I am holding your strike count steady out of respect for the lives recovered, but ${townName} expects tighter execution next time.`
  ],
  timer_expired: [
    ({ townName, location }) => `We ran out of clock at ${location}, and a family in ${townName} paid the price. The Agency expects faster mobilization, sharper intel use, and less wasted transit time.`,
    ({ townName, repType }) => `Too slow on a time-critical ${repType} call. Hesitation and inefficient quadrant coverage cost us the survival window—${townName} needs a commander who stays ahead of the timer.`,
    ({ townName, location }) => `Unacceptable turnaround at ${location}. The survival clock does not wait for guesswork; tighten your search grid priorities immediately or oversight will step in.`,
    ({ townName }) => `Another missed survival window puts serious pressure on my desk. County leadership funds ${townName} SAR for rapid results, not late arrivals.`
  ],
  extraction_expired: [
    ({ townName, location }) => `Your crew found the subject at ${location}, which makes losing them on the carry out even harder to swallow. Commit a Litter Team, pack Trauma Med Kits, and manage carrier stamina before tackling the return route in ${townName}.`,
    ({ townName, repType }) => `Search is only half the mission on a ${repType} call. We located the patient and still lost the Extraction Window—${townName} needs faster evac coordination and better gear support off the mountain.`,
    ({ townName, location }) => `They had eyes on the patient at ${location}, yet we could not get them to Trailhead EMS in time. Use multi-searcher carry teams and Trail/ATV routes to shave minutes when every second counts in ${townName}.`,
    ({ townName }) => `Locating a patient without completing the rescue leaves the mission unfinished. County leadership expects ${townName} SAR to plan both the search and the extraction.`
  ],
  crew_sidelined: [
    ({ townName, location, injuredRtbCount = 0, pulledOutRtbCount = 0, extractionLosses = 0 }) => extractionLosses > 0
      ? `Our team located the subject at ${location}, but injuries and pull-outs collapsed the carry line before reaching Trailhead EMS. Protect your carriers with Litter Teams, capability, and gear before deploying ${townName} crews again.`
      : injuredRtbCount === 0 && pulledOutRtbCount > 0
        ? `Every single responder at ${location} pulled themselves off the line before the search finished. ${townName} SAR needs real crew commitment and command authority—use your Influence or build a steadier roster.`
        : injuredRtbCount > 0 && pulledOutRtbCount > 0
          ? `Between field injuries and early crew pull-outs at ${location}, your entire line collapsed before the subject was found. Audit your crew capability, gear, and command readiness before deploying ${townName} personnel again.`
          : `Sending every responder at ${location} into hazards until the whole roster is sidelined is a command failure. Audit your crew capability ratings and risk exposure before deploying ${townName} personnel again.`,
    ({ townName, repType, injuredRtbCount = 0, pulledOutRtbCount = 0 }) => injuredRtbCount === 0 && pulledOutRtbCount > 0
      ? `I am looking at an empty field line from that ${repType} call because every volunteer bailed early. County leadership expects ${townName} responders to stay on task when lives are on the line.`
      : `I am looking at an empty field line and a full incident report from that ${repType} call. High-risk terrain demands proper gear, Fire support, or seasoned specialists—not reckless assignments.`,
    ({ townName, injuredRtbCount = 0, pulledOutRtbCount = 0 }) => injuredRtbCount === 0 && pulledOutRtbCount > 0
      ? `Zero patients recovered because your entire ${townName} team walked off the search grid. Tighten crew reliability and keep your command voice strong when calls go sideways.`
      : `Your volunteers trust you to bring them back in one piece. Burning through the entire ${townName} crew in hazardous quadrants raises serious questions about field safety and readiness.`,
    ({ townName, location, injuredRtbCount = 0, pulledOutRtbCount = 0 }) => injuredRtbCount === 0 && pulledOutRtbCount > 0
      ? `Zero patients recovered and every searcher pulled out of ${location} mid-mission. The Agency cannot fund a unit that abandons an active search.`
      : `Zero patients recovered and every searcher pulled out of ${location}. The Agency cannot tolerate avoidable crew casualties—get your safety protocol under control.`
  ],
  first_failure_grace: [
    ({ townName, location, wasFirstMission }) => wasFirstMission
      ? `That starter call at ${location} got away from us. Because this is your first failed operation, I am holding off on a formal strike or fine—consider this your one-time grace warning. Your SAR Agency Standing took a -1 hit, and future county calls in ${townName} will only get tougher with full strikes and escalating penalties.`
      : `We lost that call at ${location}, Commander. Because this is your first failed mission, I am granting a one-time grace warning—no formal strike, fine, or Influence loss this time. Your SAR Agency Standing still dropped by -1, and any future failure in ${townName} will carry full strikes and penalties.`,
    ({ townName, repType, wasFirstMission }) => wasFirstMission
      ? `Losing an easy opening ${repType} call is a rough start, Commander. I am extending a one-time first-failure grace—no strike on your record yet, only a -1 drop in SAR Agency Standing. Real emergencies in ${townName} get much harder from here, and future failures will trigger full strikes and penalties.`
      : `A failed ${repType} response hurts, but I am holding your strike count at 0/4 under our first-failure grace policy. Take the -1 SAR Agency Standing warning seriously—every failed operation in ${townName} after this one brings formal strikes, fines, and oversight action.`,
    ({ townName, location }) => `Because this is your first failed operation at ${location}, County Oversight is applying a one-time grace warning instead of a formal strike. Your SAR Agency Standing still dropped -1—tighten your dispatch plan before the next call in ${townName}, because full strikes apply from here on out.`
  ],
  termination_standing_zero: [
    ({ commanderName, townName }) => `Effective immediately, the County SAR Oversight Board has revoked the commission of Incident Commander ${commanderName} for ${townName}. Your SAR Agency Standing has fallen to 0/15, leaving the county with zero operational confidence in your command.`,
    ({ commanderName, townName }) => `Order of Removal — ${townName} SAR Unit: With SAR Agency Standing collapsing to 0/15, County Oversight can no longer authorize Incident Commander ${commanderName} to lead emergency field operations. Your contract is terminated effective immediately.`
  ],
  termination_both: [
    ({ commanderName, townName }) => `Effective immediately, the County SAR Oversight Board has permanently revoked the commission of Incident Commander ${commanderName} for ${townName}. Reaching both 4 consecutive mission failures and 0/15 SAR Agency Standing leaves this office no choice but to relieve you of command.`,
    ({ commanderName, townName }) => `Order of Removal — ${townName} SAR Unit: Four consecutive failed operations and a complete collapse to 0/15 SAR Agency Standing have forced the Agency Administrator to terminate Commander ${commanderName}'s appointment effective immediately.`
  ],
  victory: [
    ({ commanderName, townName, difficultyLabel }) => `Commander ${commanderName}, you took a leaking shack with zero funding and built ${townName} into the premier Search & Rescue command in the region. Achieving 15/15 SAR Agency Standing on ${difficultyLabel} earns you the County Board's highest commendation—the mountain is in the best hands it has ever known.`,
    ({ commanderName, townName }) => `Official Commendation — ${townName} SAR Command: Reaching 15/15 SAR Agency Standing is a landmark achievement. Under Incident Commander ${commanderName}'s leadership, families across ${townName} sleep safer knowing your crews will bring them home. The radio is yours for as long as you choose to serve.`,
    ({ commanderName, townName, difficultyLabel }) => `Remarkable work, Commander ${commanderName}. Every rescue, night push, and tough call on the radio brought ${townName} to 15/15 Agency Standing (${difficultyLabel}). County leadership grants you full permanent charter—continue commanding in Endless Mode whenever the dispatch board lights up.`
  ],
  termination: [
    ({ commanderName, townName, outcomeReason }) => outcomeReason === 'crew_sidelined'
      ? `Effective immediately, the County SAR Oversight Board has revoked the commission of Incident Commander ${commanderName} for ${townName}. Four consecutive failed operations—culminating in a complete field safety breakdown—leave this office no choice but to relieve you of command.`
      : `Effective immediately, the County SAR Oversight Board has revoked the commission of Incident Commander ${commanderName} for ${townName}. Four consecutive failed operations—ending in another missed survival window—demonstrate an inability to meet minimum operational standards.`,
    ({ commanderName, townName }) => `Order of Removal — ${townName} SAR Unit: After four consecutive mission failures despite formal warnings, financial oversight penalties, and crew morale breakdowns, Incident Commander ${commanderName} is hereby relieved of duty effective immediately.`,
    ({ commanderName, townName, outcomeReason }) => outcomeReason === 'crew_sidelined'
      ? `This office can no longer put ${townName} volunteers at risk under your leadership. Following a fourth consecutive failure marked by total crew incapacitation, Commander ${commanderName}'s authority over ${townName} SAR is permanently terminated.`
      : `Public trust in ${townName} Search & Rescue has reached a breaking point. Four straight failed calls have forced the Agency Administrator to terminate Commander ${commanderName}'s appointment effective immediately.`
  ]
};

// Phase 4.9.4: HQ Level 4 Back-to-Back Priority Callout Prompts & Refusal Lines (1-2 concise sentences)
export const BACK_TO_BACK_PROMPTS = {
  afterWin: [
    ({ townName }) => `Great work bringing them out, Commander, but County Dispatch just lit up with a second live emergency near ${townName}. Your crew hasn't stood down yet—can you roll straight into a back-to-back callout with current stamina and injuries carrying over?`,
    () => `No time to unpack the trucks—another urgent backcountry SOS just dropped on Channel 16. If your field team can handle an immediate back-to-back deployment as-is, County Oversight is authorizing priority hazard pay.`,
    ({ townName }) => `Solid extraction, Commander, but dispatch has zero spare regional units available around ${townName}. Are you willing to push straight into a second live call before your squad rests?`
  ],
  afterLoss: [
    () => `I know that last call was rough, Commander, and your crew is already worn down—but another live emergency just hit dispatch with nobody else in range. Can your team roll straight out with current stamina and injuries intact?`,
    ({ townName }) => `We'll review that outcome later—right now ${townName} has another active distress call and you're the only regional command on frequency. Can your remaining field-ready crew take an immediate back-to-back deployment?`,
    () => `Tough debrief, Commander, yet the mountain doesn't wait for a clean shift change. Another priority SOS just came across the wire—say the word if your team can respond immediately as-is.`
  ]
};

export const BACK_TO_BACK_DENY_LINES = {
  noFine: [
    () => `Copy that—standing your unit down and routing the priority call to mutual aid. County Oversight is logging a -1 Agency Standing mark for declining an active regional callout.`,
    () => `Understood, Commander. Your crew gets their rest, though declining a live priority callout costs -1 SAR Agency Standing on your regional record.`
  ],
  withFine: [
    ({ fine }) => `Standing down noted, Commander—County Dispatch had to scramble emergency out-of-county mutual aid. You're taking -1 Agency Standing and a ${fine} administrative coverage fine.`,
    ({ fine }) => `Declining a priority callout at Regional Command level carries real cost. County Oversight logged -1 SAR Agency Standing and billed a ${fine} mutual-aid dispatch fine to your unit.`
  ]
};

// Phase 4.9.8a: Severe Weather Agency Administrator Safety Check Prompts & Stand-Down Debrief Notes
export const SEVERE_WEATHER_ADMIN_PROMPTS = {
  lowRisk: [
    ({ location }) => `Commander, Heavy Storm conditions just rolled over ${location} and conditions are turning ugly. With a low-urgency subject, you have full authorization to pull your teams off the mountain and let the front pass before relief resumes.`,
    ({ location }) => `Severe weather advisory across ${location}, Commander. No sense risking local volunteers in a heavy storm—say the word to stand your crews down until the front clears, or keep pushing for storm hazard pay.`
  ],
  moderateRisk: [
    ({ location }) => `Commander, trail footing and visibility at ${location} are deteriorating fast in this Heavy Storm. You may stand your local volunteers down now while county heavy-rescue relief stages to take over, or hold the field for a storm bonus.`,
    ({ location }) => `Heavy Storm hammering ${location}—field risk is climbing rapidly on every sector. I can pull your team off safely and hand over to county relief, or authorize a storm hazard bonus if you stay in the field.`
  ],
  highRisk: [
    ({ location }) => `Commander, I know lives are on the line at ${location}, but this Heavy Storm puts your local unit in severe jeopardy. You can pull your squad out now and hand the live rescue off to National Guard PJs and Air Rescue, or push through for maximum storm hazard pay.`,
    ({ location }) => `Extreme storm warning over ${location} during a critical rescue. If you stand down now, National Guard PJs and Air Rescue will assume the active mission—otherwise, County Oversight authorizes top storm hazard pay to stay in the field.`
  ]
};

export const SEVERE_WEATHER_DEBRIEF_NOTES = {
  easy: [
    ({ location }) => `Good safety judgment pulling your volunteers off ${location} before the Heavy Storm put anyone in the ER. Relief teams will resume as soon as the front clears—zero strikes logged and partial storm-response stipend issued.`,
    ({ location }) => `Smart call standing down during the Heavy Storm at ${location}. Protecting volunteer safety comes first on low-urgency calls; partial stipend issued with zero impact to your record.`
  ],
  medium: [
    ({ location }) => `Stand-down logged at ${location} due to Heavy Storm conditions. County heavy-rescue relief is assuming the search—no mission pay issued, but zero strikes and zero Standing penalty placed on your file.`,
    ({ location }) => `Prudent safety withdrawal from ${location} as the storm escalated. County relief crews are taking over the grid; no payout this cycle, and your command record remains completely clean.`
  ],
  hard: [
    ({ location }) => `Local crews pulled safely out of the Heavy Storm at ${location} while National Guard PJs and Air Rescue assumed the critical extraction. Zero strikes recorded, though the emergency handoff carries a -$50 coordination fee, -1 Influence, and -1 Agency Standing.`,
    ({ location }) => `National Guard Air Rescue took over the live mission at ${location} after your storm stand-down. No strike issued for protecting your squad, though County Oversight assessed the standard high-urgency handoff fee (-$50, -1 Inf, -1 Standing).`
  ]
};
