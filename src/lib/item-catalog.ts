/**
 * The grocery categories the price log actually uses, plus a keyword opinion
 * for the items that sit in "Other/Misc".
 *
 * A suggestion is offered, never applied on its own: it is a token match on the
 * item name, the screen shows the rule that matched, and the user accepts it.
 * When no token matches, no suggestion is made — "Other/Misc" is the honest
 * answer, not a guess.
 */
export const GROCERY_CATEGORIES = [
  'Bakery (Sandwich/Kubbo)',
  'Dairy & Eggs',
  'Fresh Produce',
  'Meat & Proteins',
  'Snacks & Drinks',
  'Pantry Essentials',
  'Personal & Home Care',
  'Other/Misc',
] as const;

export type GroceryCategory = (typeof GROCERY_CATEGORIES)[number];

const RULES: Array<{ category: GroceryCategory; re: RegExp }> = [
  {
    category: 'Dairy & Eggs',
    re: /\bMILK\b|\bLABAN\b|\bLABNEH\b|\bYOGH?URT\b|\bCHEESE\b|\bCHEDDAR\b|\bMOZZARELLA\b|\bBUTTER\b|\bCREAM\b|\bEGGS?\b|\bNIDO\b|\bANCHOR\b|\bPUCK\b|\bKIRI\b/,
  },
  {
    category: 'Bakery (Sandwich/Kubbo)',
    re: /\bBREAD\b|\bBUNS?\b|\bKUBBO?S?\b|\bSAMOON\b|\bBAGUETTE\b|\bTOAST\b|\bCROISSANT\b|\bBAKERY\b|\bPUFF\b|\bROTI\b|\bPARATHA\b/,
  },
  {
    category: 'Fresh Produce',
    re: /\bTOMATO\w*|\bPOTATO\w*|\bONION\w*|\bCUCUMBER\b|\bLETTUCE\b|\bCARROT\w*|\bCABBAGE\b|\bBANANA\w*|\bAPPLE\w*|\bORANGE\w*|\bLEMON\w*|\bGARLIC\b|\bGINGER\b|\bMINT\b|\bPARSLEY\b|\bCORIANDER\b|\bSPINACH\b|\bGRAPE\w*|\bMANGO\w*|\bWATERMELON\b|\bPOMEGRANATE\b|\bDATES?\b|\bCUCUM\w*|\bPEPPER\b/,
  },
  {
    category: 'Meat & Proteins',
    re: /\bCHICKEN\b|\bBEEF\b|\bMUTTON\b|\bLAMB\b|\bFISH\b|\bPRAWN\w*|\bSHRIMP\w*|\bMEAT\b|\bMINCE\b|\bTURKEY\b|\bSAUSAGE\w*/,
  },
  {
    category: 'Snacks & Drinks',
    re: /\bPEPSI\b|\bCOLA\b|\bSPRITE\b|\b7UP\b|\bJUICE\b|\bWATER\b|\bCHIPS?\b|\bBISCUIT\w*|\bCOOKIE\w*|\bCHOCOLATE\b|\bCANDY\b|\bNUTS?\b|\bTEA\b|\bCOFFEE\b|\bNESCAFE\b|\bICE CREAM\b|\bSNACK\w*|\bPEANUT\w*/,
  },
  {
    category: 'Pantry Essentials',
    re: /\bRICE\b|\bFLOUR\b|\bATTA\b|\bSUGAR\b|\bOIL\b|\bSALT\b|\bPASTA\b|\bMACARONI\b|\bSAUCE\b|\bMAYONNAISE\b|\bMAYO\b|\bKETCHUP\b|\bVINEGAR\b|\bSPICE\w*|\bMASALA\b|\bLENTIL\w*|\bBEANS?\b|\bTINNED\b|\bCANNED\b|\bTUNA\b|\bHONEY\b|\bJAM\b|\bTEH\b/,
  },
  {
    category: 'Personal & Home Care',
    re: /\bSHAMPOO\b|\bSOAP\b|\bDETERGENT\b|\bTISSUE\w*|\bCLEANER\b|\bTOOTHPASTE\b|\bTOOTHBRUSH\b|\bRAZOR\b|\bSANITARY\b|\bDIAPER\w*|\bDISHWASH\w*|\bBLEACH\b|\bHAND WASH\b|\bLINERS?\b|\bCONTAINER\w*|\bFOIL\b|\bCLING\b/,
  },
];

export interface ItemSuggestion {
  category: GroceryCategory;
  /** The token that matched, so the screen can show why. */
  matched: string;
}

/** A keyword opinion for a grocery item, or null when nothing matches. */
export function suggestItemCategory(name: string): ItemSuggestion | null {
  const key = name.toUpperCase();
  for (const rule of RULES) {
    const hit = rule.re.exec(key);
    if (hit) return { category: rule.category, matched: hit[0] };
  }
  return null;
}

/** The colour each grocery category uses in the price screens. */
export const GROCERY_COLORS: Record<string, string> = {
  'Bakery (Sandwich/Kubbo)': '#fbbf24',
  'Dairy & Eggs': '#93c5fd',
  'Fresh Produce': '#34d399',
  'Meat & Proteins': '#fb7185',
  'Snacks & Drinks': '#f97316',
  'Pantry Essentials': '#a3e635',
  'Personal & Home Care': '#f472b6',
  'Other/Misc': '#94a3b8',
  Uncategorised: '#64748b',
};

export function groceryColor(category: string): string {
  return GROCERY_COLORS[category] ?? '#94a3b8';
}
