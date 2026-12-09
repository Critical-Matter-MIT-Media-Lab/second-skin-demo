// Everything a participant reads or picks from, in one file.
//
// The `key` of every option is what gets written into <ID>_choices.json and
// read by Grasshopper, so a key is a contract: renaming one silently empties an
// output on the canvas rather than raising an error. Labels and blurbs are only
// ever shown on screen and can be changed freely.
//
// PLACEHOLDER — the option lists below are provisional. Set them against the
// real pattern catalogue and the real outline library before any session runs.
//
// An option may carry `thumb: 'design_tool/thumbs/<name>.jpg'` — a snapshot of
// the choice, shown inside its bubble on the design screen. Without one the
// bubble shows the option's initial.

// The five prebaked outlines in design_library, in the library's own order
// (Outline::1..5). Keys are ASCII because they travel through JSON and layer
// names; the accent lives only in the label.
// `{g}` in a thumb path is replaced with the participant's own gender initial
// when the disc is drawn, so an outline is always previewed on the body they
// are designing for.
export const OUTLINES = [
  { key: 'bodice',    label: 'Bodice',     blurb: 'A close-fitting piece over the upper body.',
    thumb: 'design_tool/thumbs/{g}_bodice.png' },
  { key: 'decollete', label: 'D\u00e9collet\u00e9', blurb: 'A deep neckline open down the middle.',
    thumb: 'design_tool/thumbs/{g}_decollete.png' },
  { key: 'volute',    label: 'Volute',     blurb: 'Spiralling shoulders over an open front.',
    thumb: 'design_tool/thumbs/{g}_volute.png' },
  { key: 'cuirass',   label: 'Cuirass',    blurb: 'A breastplate over the chest, hem lifted at the middle.',
    thumb: 'design_tool/thumbs/{g}_cuirass.png' },
  { key: 'lacuna',    label: 'Lacuna',     blurb: 'An organic field, opened by hollows.',
    thumb: 'design_tool/thumbs/{g}_lacuna.png' },
];

// A pattern is the same wherever it lands, so unlike the outlines these discs
// carry no {g}: one swatch each, drawn from preview_renders/working_files/
// swatches.3dm by backend/scripts/export_pattern_thumbs.py.
// The order here is the order the participant sees, AND the order the
// Grasshopper canvas is wired in — Full Session Pipeline's Stream Filter takes
// inputs 0-4 in exactly this sequence, and PATTERN_CODE in both readers
// repeats it. One order everywhere: a number handed to that filter means the
// same pattern at every end of the pipeline.
//
// So reordering this list is not a presentation change. Re-wire the canvas
// first, then this, then PATTERN_CODE — and the test in
// backend/grasshopper/tests/ fails until all three agree.
export const PATTERNS = [
  { key: 'polygon',    label: 'Polygon',    blurb: 'A tessellation of cells, packed edge to edge.',
    thumb: 'design_tool/thumbs/polygon.png' },
  { key: 'density',    label: 'Density',    blurb: 'A field of points, scattered across the surface.',
    thumb: 'design_tool/thumbs/density.png' },
  { key: 'growth',     label: 'Growth',     blurb: 'One line that grows and folds until it fills its ground.',
    thumb: 'design_tool/thumbs/growth.png' },
  { key: 'circle',     label: 'Circle',     blurb: 'A packing of circles, each at maximum radius without overlap.',
    thumb: 'design_tool/thumbs/circle.png' },
  { key: 'quad',       label: 'Quad',       blurb: 'A woven grid, bending as the body bends.',
    thumb: 'design_tool/thumbs/quad.png' },
];

// Only one of these is measured from the participant's own scan. The other two
// are reference maps that have to be drawn once and warped onto the body, so
// they are design assets rather than measurements.
// The discs show the reading itself — the same default maps the library ships,
// bright where the reading runs strongest.
export const BODY_INPUTS = [
  { key: 'curvature',   label: 'Curvature',      blurb: 'How your surface bends, measured from your own scan.',
    thumb: 'design_tool/thumbs/{g}_curvature.png' },
  { key: 'langer',      label: 'Langer lines',   blurb: 'The grain of the skin: the directions it holds tension.',
    thumb: 'design_tool/thumbs/{g}_langer.png' },
  { key: 'sensitivity', label: 'Sensitivity',    blurb: 'Where skin feels touch most keenly.',
    thumb: 'design_tool/thumbs/{g}_sensitivity.png' },
];

// ---------------------------------------------------------------- estimates ---
// Rough figures per pattern for the preview panel — PLACEHOLDER until the
// config session pins the real settings (layers and speed per pattern, from
// the standardization sheet).
export const ESTIMATES = {
  growth:     { time: '45\u201355 min', material: '~110 g' },
  polygon:    { time: '30\u201340 min', material: '~60 g'  },
  density:    { time: '30\u201340 min', material: '~55 g'  },
  quad:       { time: '45\u201355 min', material: '~105 g' },
  circle:     { time: '35\u201350 min', material: '~75 g'  },
};

// ------------------------------------------------------------------ survey ---
// The approved post-session questionnaire, verbatim from the COUHES protocol
// document (FiberDrooling COUHES_Final, "Post-Study Questionnaire"). Keys
// become columns in all_sessions.csv as q_<key>, so they must stay stable.
export const SURVEY_SECTIONS = [
  {
    title: 'The design process',
    items: [
      { key: 'choices_shaped', label: 'I understood how my choices shaped the design.' },
      { key: 'made_for_body',  label: 'I felt that the piece was made specifically for my body.' },
      { key: 'authorship',     label: 'I felt a sense of authorship over what was created.' },
      { key: 'interface_easy', label: 'The design interface was easy to understand and use.' },
      { key: 'shape_wanted',   label: 'I was able to shape the piece the way I wanted.' },
    ],
  },
  {
    title: 'The fabrication experience',
    items: [
      { key: 'phys_comfort',    label: 'I felt physically comfortable during fabrication.' },
      { key: 'warmth_comfort',  label: 'The warmth of the material on my skin was comfortable.' },
      { key: 'felt_safe',       label: 'I felt safe during the process.' },
      { key: 'control_stop',    label: 'I felt in control, knowing I could pause or stop at any time.' },
      { key: 'recline_comfort', label: 'Reclining during fabrication was comfortable.' },
    ],
  },
  {
    title: 'The result and overall experience',
    items: [
      { key: 'satisfied',  label: 'I am satisfied with the piece that was made.' },
      { key: 'meaningful', label: 'The piece felt meaningful or personal to me.' },
      { key: 'engaging',   label: 'I found the overall experience engaging or enjoyable.' },
      { key: 'again',      label: 'I would take part in something like this again.' },
    ],
  },
];

export const SURVEY_WORDS = [
  { key: 'overall_comfort', type: 'choice',
    label: 'Overall, how comfortable did you feel during the session?',
    options: ['Very uncomfortable', 'Uncomfortable', 'Neutral', 'Comfortable', 'Very comfortable'] },
  { key: 'discomfort_moment', type: 'text',
    label: 'Was there any moment you felt discomfort, physical or emotional? If so, please describe.' },
  { key: 'anything_else', type: 'text',
    label: 'Is there anything else you would like to share about your experience?' },
];

export const SCALE_MAX = 5;
export const SCALE_LOW = 'Strongly disagree';
export const SCALE_HIGH = 'Strongly agree';
