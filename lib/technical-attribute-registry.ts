/**
 * Reviewed meanings of manufacturer technical attributes. A code appears here only after its name, unit and the device
 * classes it applies to were checked. Unlisted codes are never read as a rating, a pole count or a breaking capacity,
 * however similar their name looks. Entries are scoped by ETIM class because one code can mean different things
 * (or be absent) in another class, and one class can carry several look-alike features.
 *
 * Provenance of every entry: the ETIM International viewer page for the class version published for ETIM 9.0
 * (see `checkedAgainst`), and Schneider Product Catalog V2 responses requested with `etim-version=ETIM-9.0` on
 * 2026-12-12, which return release "9". Features the viewer does not list for a class (for example the MCB breaking
 * capacities EF009556 and EF009557) are left unmapped. Every entry is `pending` until a Chadwick reviewer approves it.
 *
 * To add an entry: confirm the code, unit and class on the ETIM viewer and in a live sample, then record the reviewer.
 */
export type SpecKey =
  | 'currentRatingAmps' | 'ac3OperationalCurrentAmps' | 'poles' | 'breakingCapacityKa' | 'ratedVoltageV'
  | 'widthMm' | 'heightMm' | 'depthMm' | 'widthModules';

export type SpecUnit = 'A' | 'kA' | 'V' | 'mm' | null;

export interface ReviewedAttribute {
  system: 'ETIM';
  /** The ETIM release string stored with the product ("9" for ETIM-9.0). Other releases are not matched. */
  version: string;
  code: string;
  /** ETIM classes this meaning applies to. The same code in any other class is not matched. */
  classes: readonly string[];
  key: SpecKey;
  /** The unit the supplier states for this feature. `null` means a plain count. */
  unit: SpecUnit;
  /** Standard and conditions the value refers to, where the feature name states them. */
  standard?: string;
  /** Official feature name as shown on the ETIM viewer. */
  name: string;
  /**
   * `pending`: the code, name and unit were compared with the sources below, but no Chadwick reviewer has signed the
   * mapping off. Surfaces show such values as "manufacturer ETIM 9, mapping pending Chadwick review", never as verified.
   */
  reviewStatus: 'pending' | 'approved';
  /** Where the meaning was checked, by ETIM release. Matching still uses `version`, the release the supplier stores. */
  checkedAgainst: readonly { release: string; source: string }[];
  reviewedBy: string;
  reviewedOn: string;
}

/** ETIM classes seen in the live sample, with the supplier-declared English class name for ETIM 9. */
export const reviewedClasses: Readonly<Record<string, string>> = {
  EC000042: 'Miniature circuit breaker (MCB)',
  EC000228: 'Power circuit-breaker for trafo/generator/installation protection',
  EC000905: 'Earth leakage circuit breaker',
  EC000066: 'Power contactor, AC switching',
  EC000216: 'Switch disconnector (low voltage)',
  EC002301: 'Multifunction measuring instrument',
  EC000261: 'Enclosure/cabinet (empty)',
};

const by = 'automated comparison 2026-12-12; no Chadwick reviewer yet';
const on = '2026-12-12';
/** ETIM viewer class version that is published for ETIM 9.0, read on 2026-12-12. */
const viewerVersion: Record<string, number> = { EC000042: 9, EC000228: 8, EC000905: 9, EC000066: 8, EC000216: 8, EC002301: 6, EC000261: 9 };
const entry = (code: string, name: string, classes: string[], key: SpecKey, unit: SpecUnit, standard?: string): ReviewedAttribute => ({
  system: 'ETIM', version: '9', code, name, classes, key, unit, ...(standard ? { standard } : {}),
  reviewStatus: 'pending',
  checkedAgainst: [
    ...classes.map(classCode => ({ release: '9.0', source: `viewer.etim-international.com/class/${classCode}/${viewerVersion[classCode]}` })),
    { release: '9', source: 'Supplier-declared names and units, Schneider Product Catalog V2 with etim-version ETIM-9.0, 2026-12-12' },
  ],
  reviewedBy: by, reviewedOn: on,
});

const dimensionClasses = ['EC000066', 'EC000216', 'EC002301', 'EC000261'];

export const reviewedAttributes: readonly ReviewedAttribute[] = [
  entry('EF000227', 'Rated current', ['EC000042', 'EC000905'], 'currentRatingAmps', 'A'),
  entry('EF001389', 'Rated permanent current Iu', ['EC000228', 'EC000216'], 'currentRatingAmps', 'A'),
  // Kept apart from the generic rating: it is a utilisation-category current, not a rated or continuous current.
  entry('EF001392', 'Rated operation current Ie at AC-3, 400 V', ['EC000066'], 'ac3OperationalCurrentAmps', 'A', 'AC-3, 400 V'),
  entry('EF008618', 'Number of poles (total)', ['EC000042', 'EC000905'], 'poles', null),
  entry('EF001391', 'Number of poles', ['EC000228', 'EC000216'], 'poles', null),
  entry('EF007048', 'Rated short-circuit breaking capacity Icu at 400 V, 50 Hz', ['EC000228'], 'breakingCapacityKa', 'kA', 'Icu, 400 V, 50 Hz'),
  entry('EF011981', 'Rated short-circuit breaking capacity Icn according to EN 61009-1', ['EC000905'], 'breakingCapacityKa', 'kA', 'Icn, EN 61009-1'),
  entry('EF000228', 'Rated voltage', ['EC000042', 'EC000905'], 'ratedVoltageV', 'V'),
  entry('EF003977', 'Rated voltage', ['EC000228'], 'ratedVoltageV', 'V'),
  entry('EF001435', 'Rated operating voltage', ['EC000216'], 'ratedVoltageV', 'V'),
  entry('EF000008', 'Width', dimensionClasses, 'widthMm', 'mm'),
  entry('EF000040', 'Height', dimensionClasses, 'heightMm', 'mm'),
  entry('EF000049', 'Depth', dimensionClasses, 'depthMm', 'mm'),
  // A count of modules (modular spacings). It is never converted to millimetres here: the module pitch is not stated.
  entry('EF002950', 'Width in number of modular spacings', ['EC000042', 'EC000216', 'EC000905'], 'widthModules', null),
];
