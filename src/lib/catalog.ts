import type { Category, CategoryId } from './types';

/**
 * The category catalogue. Colours stay distinguishable on the dark surface.
 * `fees` is bank charges (not a merchant), `cash` is a row with no merchant.
 */
export const CATEGORIES: Category[] = [
  { id: 'dining', label: 'Dining & cafés', short: 'Dining', color: '#fb7185', blurb: 'Restaurants, cafés, bakeries and fast food.' },
  { id: 'delivery', label: 'Delivery apps', short: 'Delivery', color: '#f97316', blurb: 'Orders placed through a delivery platform.' },
  { id: 'groceries', label: 'Groceries', short: 'Groceries', color: '#34d399', blurb: 'Supermarkets, hypermarkets, baqalas and convenience stores.' },
  { id: 'shopping', label: 'Shopping & retail', short: 'Shopping', color: '#c084fc', blurb: 'Clothing, gifts, perfumes, electronics and other retail.' },
  { id: 'online', label: 'Online & BNPL', short: 'Online', color: '#60a5fa', blurb: 'Marketplaces, apps and buy-now-pay-later providers.' },
  { id: 'travel', label: 'Travel & stays', short: 'Travel', color: '#38bdf8', blurb: 'Hotels, flights and booking platforms.' },
  { id: 'government', label: 'Government & fees', short: 'Gov & fees', color: '#fbbf24', blurb: 'Police, municipality, civil defence, licensing and admin charges.' },
  { id: 'health', label: 'Health & optical', short: 'Health', color: '#22d3ee', blurb: 'Opticians, pharmacies, clinics and supplements.' },
  { id: 'personal-care', label: 'Personal care', short: 'Personal', color: '#f472b6', blurb: 'Barbers, salons and grooming.' },
  { id: 'leisure', label: 'Leisure & events', short: 'Leisure', color: '#818cf8', blurb: 'Cinemas, ticketing, venues, sport and entertainment.' },
  { id: 'transport', label: 'Transport & fuel', short: 'Transport', color: '#2dd4bf', blurb: 'Fuel, taxis, parking, metro and ride-hailing.' },
  { id: 'bills', label: 'Bills & utilities', short: 'Bills', color: '#a3e635', blurb: 'Telecom, internet, electricity, water and insurance.' },
  { id: 'fees', label: 'Bank fees', short: 'Fees', color: '#94a3b8', blurb: 'Charges the bank adds to the card itself.' },
  { id: 'cash', label: 'Cash & unlabelled', short: 'Cash', color: '#7c8899', blurb: 'Rows the source exported with no merchant name.' },
  { id: 'uncategorized', label: 'Needs a category', short: 'Unsorted', color: '#64748b', blurb: 'No rule matched this merchant — assign one and every row follows.' },
];

export const CATEGORY_BY_ID: Record<CategoryId, Category> = Object.fromEntries(
  CATEGORIES.map((c) => [c.id, c]),
) as Record<CategoryId, Category>;

export function categoryColor(id: CategoryId): string {
  return CATEGORY_BY_ID[id]?.color ?? '#64748b';
}

export function categoryLabel(id: CategoryId): string {
  return CATEGORY_BY_ID[id]?.label ?? 'Needs a category';
}

/**
 * Merchant rules, first match wins, tested against the normalised key
 * (uppercase, legal suffixes and city names removed).
 *
 * Order matters: delivery before dining (CAREEM QUIK is food, CAREEM is a taxi),
 * groceries before dining (a hypermarket café is still groceries), travel before
 * dining (a hotel restaurant is a stay).
 *
 * Still deliberately absent: anything ambiguous — "ALZAEEM ALDAHABI", "GRAY
 * MACKENZIE", a bare "DATE". Those wait in *Needs a category* rather than being
 * guessed.
 */
const RULES: Array<{ re: RegExp; category: CategoryId }> = [
  { re: /\bTALABAT\b|\bKEETA\b|\bDELIVEROO\b|\bZOMATO\b|\bCAREEM QUIK\b|\bCAREEM SHOPS\b|\bINSTASHOP\b|\bNOWNOW\b/, category: 'delivery' },

  { re: /\bLULU\b|\bCARREFOUR\b|\bCRREFOUR\b|\bHYPER ?MARKET\b|\bSUPER ?MARKET\b|\bMAF MKT\b|\bBAQALA\b|\bBAQ\b|\bMINI MARKE\b|\bGROCERY\b|\bCOOP\b|\bRED ZOOM\b|\bSPINNEYS\b|\bCHOITHRAM\b/, category: 'groceries' },

  { re: /\bHOTEL\b|\bBOOKING\b|\bAIRBNB\b|\bMARRIOTT\b|\bHILTON\b|\bSHERATON\b|\bROTANA\b|\bAIRLINE\b|\bAIRWAYS\b|\bETIHAD\b|\bEMIRATES AIR\b|\bFLYDUBAI\b|\bAGODA\b|\bEXPEDIA\b/, category: 'travel' },

  { re: /\bAMAZON\b|\bNOON\b|\bALIEXPRESS\b|\bSHEIN\b|\bTABBY\b|\bTAMARA\b|\bNAMSHI\b|\bGROUPON\b/, category: 'online' },

  { re: /\bOPTIC\w*|\bPHARMAC\w*|\bPHARMACY\b|\bCLINIC\b|\bHOSPITAL\b|\bMEDICAL\b|\bDENTAL\b|\bIHERB\b/, category: 'health' },

  { re: /\bSHAVE N SHAPE\b|\bSALON\b|\bBARBER\b|\bGENTS\b|\bSPA\b|\bGROOMING\b/, category: 'personal-care' },

  { re: /\bPOLICE\b|\bMUNICIPAL\w*|\bADMINIST\w*|\bTRAFFIC\b|\bRTA\b|\bFINE\b|\bCOURT\b|\bCIVIL DEFENSE\b|\bADPAY\b|\bDRIVING\b|\bMINISTRY\b|\bMOI\b/, category: 'government' },

  { re: /\bADNOC\b|\bENOC\b|\bEPPCO\b|\bPETROL\b|\bFUEL\b|\bPARKIN\b|\bTAXI\b|\bCAREEM\b|\bUBER\b|\bMETRO\b|\bTRANSPORT\b/, category: 'transport' },

  { re: /\bETISALAT\b|\bVIRGIN\b|\bDU MOBILE\b|\bE& DIGITAL\b|\bADDC\b|\bDEWA\b|\bSEWA\b|\bAADC\b|\bUTILITY\b|\bINSURANCE\b|\bMEDIA\b/, category: 'bills' },

  { re: /\bETHARA\b|\bSPORTSCIT\w*|\bSTADIUM\b|\bCINEMA\b|\bVOX\b|\bCINE\b|\bENTERTAIN\w*|\bARENA\b|\bPLATINUMLIST\b|\bMIRAL\b|\bTHEME PARK\b/, category: 'leisure' },

  { re: /\bFASHION\w*|\bGIFTS?\b|\bPERFUMES?\b|\bVAPES?\b|\bBOUTIQUE\b|\bTAILOR\b|\bHYPE\b|\bELECTRONICS?\b/, category: 'shopping' },

  {
    re: /\bRESTAURANT\b|\bRESTURANT\b|\bHASBANI\b|\bCAFETERIA\b|\bCAFE\b|\bBURGER\w*|\bKRISPY\b|\bKREME\b|\bBAKER\w*|\bBAKERY\b|\bFOODS?\b|\bFAST FOOD\b|\bPIZZA\b|\bCOFFEE\b|\bCHICKEN\b|\bSHAWARMA\b|\bSWEETS?\b|\bGRILL\b|\bKITCHEN\b|\bBAR\b|\bPUB\b|\bSALT\b|\bBASKIN\b|\bPINKBERRY\b|\bEXPRESS\b/,
    category: 'dining',
  },
];

/** The rule-based category for a merchant, or null when nothing matched. */
export function categoryFor(key: string): CategoryId | null {
  for (const rule of RULES) {
    if (rule.re.test(key)) return rule.category;
  }
  return null;
}

/** Rules the user added in the app, checked before the built-in list. */
export function categoryForWithCustom(
  key: string,
  custom: Array<{ pattern: string; category: CategoryId }>,
): CategoryId | null {
  for (const rule of custom) {
    const pattern = rule.pattern.trim().toUpperCase();
    if (pattern && key.includes(pattern)) return rule.category;
  }
  return categoryFor(key);
}
