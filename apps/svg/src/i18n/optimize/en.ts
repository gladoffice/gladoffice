// SPDX-License-Identifier: Apache-2.0
/**
 * The Optimized SVG options panel's strings (docs/spec/svg-editor.md, Optimized SVG): a set of
 * their own, loaded with the panel, so the editor's first open does not carry them.
 */
export const optimizeEnglish = {
  'export.optimize.notice':
    'A smaller plain SVG for the web: reopening it loses the timeline, bones and layer names.',
  'export.optimize.precision': 'Precision',
  'export.optimize.precisionHint':
    'Decimals kept in coordinates and sizes. Fewer make a smaller file; too few move points visibly.',
  'export.optimize.transformPrecision': 'Transform precision',
  'export.optimize.transformPrecisionHint': 'Decimals kept in transforms and path matrices.',
  'export.optimize.multipass': 'Multipass',
  'export.optimize.multipassHint': 'Runs the optimizer again until the file stops getting smaller.',
  'export.optimize.pretty': 'Pretty print',
  'export.optimize.prettyHint': 'Indents the markup so people can read it; the file gets larger.',
  'export.optimize.indent': 'Indent',
  'export.optimize.advanced': 'Advanced',
  'export.optimize.reset': 'Reset to defaults',
  'export.optimize.info': 'About {option}',
  'export.optimize.group.document': 'Document',
  'export.optimize.group.ids': 'Ids',
  'export.optimize.group.numbers': 'Numbers and paths',
  'export.optimize.group.colours': 'Colours',
  'export.optimize.group.styles': 'Styles',
  'export.optimize.group.structure': 'Structure',
  'export.optimize.group.attributes': 'Attributes',
  'export.optimize.plugin.removeDoctype': 'Remove doctype',
  'export.optimize.plugin.removeDoctypeHint': 'Drops the <!DOCTYPE> line, which SVG does not need.',
  'export.optimize.plugin.removeXMLProcInst': 'Remove XML declaration',
  'export.optimize.plugin.removeXMLProcInstHint': 'Drops the <?xml …?> line at the top.',
  'export.optimize.plugin.removeComments': 'Remove comments',
  'export.optimize.plugin.removeCommentsHint': 'Drops <!-- comments -->.',
  'export.optimize.plugin.removeMetadata': 'Remove metadata',
  'export.optimize.plugin.removeMetadataHint':
    'Drops <metadata> elements (authoring and licence data).',
  'export.optimize.plugin.removeEditorsNSData': 'Remove editor data',
  'export.optimize.plugin.removeEditorsNSDataHint':
    'Drops attributes and elements that Inkscape, Illustrator and other editors add for themselves.',
  'export.optimize.plugin.removeTitle': 'Remove title',
  'export.optimize.plugin.removeTitleHint':
    'Drops <title>. Screen readers and tooltips use it; keep it for accessible graphics.',
  'export.optimize.plugin.removeDesc': 'Remove empty descriptions',
  'export.optimize.plugin.removeDescHint':
    'Drops <desc> elements that are empty or only say which app made the file.',
  'export.optimize.plugin.removeDimensions': 'Remove width and height',
  'export.optimize.plugin.removeDimensionsHint':
    'Drops the width and height so the picture scales to its container, keeping the viewBox.',
  'export.optimize.plugin.removeViewBox': 'Remove viewBox',
  'export.optimize.plugin.removeViewBoxHint':
    'Drops the viewBox when it matches width and height. The picture then no longer scales.',
  'export.optimize.plugin.cleanupIds': 'Shorten ids',
  'export.optimize.plugin.cleanupIdsHint':
    'Shortens ids and removes unused ones. Ids a stylesheet or script may use are left alone.',
  'export.optimize.plugin.cleanupNumericValues': 'Round numbers',
  'export.optimize.plugin.cleanupNumericValuesHint':
    'Rounds numbers to the precision and drops default units such as px.',
  'export.optimize.plugin.cleanupListOfValues': 'Round lists of numbers',
  'export.optimize.plugin.cleanupListOfValuesHint':
    'Rounds numbers in lists too (points, viewBox, dash arrays).',
  'export.optimize.plugin.convertPathData': 'Shorten path data',
  'export.optimize.plugin.convertPathDataHint':
    'Writes path data with relative and shorter commands, rounded to the precision.',
  'export.optimize.plugin.convertTransform': 'Shorten transforms',
  'export.optimize.plugin.convertTransformHint': 'Merges and shortens transform lists.',
  'export.optimize.plugin.convertShapeToPath': 'Shapes to paths',
  'export.optimize.plugin.convertShapeToPathHint':
    'Turns rectangles, lines and polygons into paths. Off by default: an animated shape would stop moving.',
  'export.optimize.plugin.convertEllipseToCircle': 'Ellipses to circles',
  'export.optimize.plugin.convertEllipseToCircleHint':
    'Writes an ellipse with equal radii as a circle.',
  'export.optimize.plugin.mergePaths': 'Merge paths',
  'export.optimize.plugin.mergePathsHint':
    'Joins neighbouring paths that have the same look into one.',
  'export.optimize.plugin.convertColors': 'Shorten colours',
  'export.optimize.plugin.convertColorsHint':
    'Writes colours in their shortest form, such as #f00.',
  'export.optimize.plugin.convertOneStopGradients': 'One-stop gradients to colours',
  'export.optimize.plugin.convertOneStopGradientsHint':
    'Replaces a gradient with a single stop by its colour.',
  'export.optimize.plugin.mergeStyles': 'Merge style elements',
  'export.optimize.plugin.mergeStylesHint': 'Joins several <style> elements into one.',
  'export.optimize.plugin.inlineStyles': 'Move styles into elements',
  'export.optimize.plugin.inlineStylesHint':
    'Moves CSS rules that match one element into its style attribute. Off by default: it can change how the drawing looks.',
  'export.optimize.plugin.minifyStyles': 'Minify styles',
  'export.optimize.plugin.minifyStylesHint':
    'Shortens CSS in <style> elements and style attributes. Animations are kept.',
  'export.optimize.plugin.convertStyleToAttrs': 'Styles to attributes',
  'export.optimize.plugin.convertStyleToAttrsHint':
    'Writes style properties as attributes where it is shorter.',
  'export.optimize.plugin.collapseGroups': 'Collapse groups',
  'export.optimize.plugin.collapseGroupsHint':
    'Removes groups that add nothing. Off by default: it breaks characters animated with bones.',
  'export.optimize.plugin.moveElemsAttrsToGroup': 'Move shared attributes to groups',
  'export.optimize.plugin.moveElemsAttrsToGroupHint':
    'Moves attributes all children share up to their group.',
  'export.optimize.plugin.moveGroupAttrsToElems': 'Move group transforms to children',
  'export.optimize.plugin.moveGroupAttrsToElemsHint': 'Moves a group transform down to its paths.',
  'export.optimize.plugin.removeHiddenElems': 'Remove hidden elements',
  'export.optimize.plugin.removeHiddenElemsHint':
    'Removes invisible elements. Off by default: it also removes shapes that fade in from hidden.',
  'export.optimize.plugin.removeEmptyContainers': 'Remove empty groups',
  'export.optimize.plugin.removeEmptyContainersHint':
    'Removes groups and other containers with nothing inside.',
  'export.optimize.plugin.removeUselessDefs': 'Remove unused definitions',
  'export.optimize.plugin.removeUselessDefsHint':
    'Removes gradients, patterns and other definitions nothing uses.',
  'export.optimize.plugin.removeEmptyText': 'Remove empty text',
  'export.optimize.plugin.removeEmptyTextHint': 'Removes text elements with no text.',
  'export.optimize.plugin.sortDefsChildren': 'Sort definitions',
  'export.optimize.plugin.sortDefsChildrenHint':
    'Orders definitions so the file compresses better.',
  'export.optimize.plugin.cleanupAttrs': 'Tidy attribute spacing',
  'export.optimize.plugin.cleanupAttrsHint':
    'Removes line breaks and extra spaces in attribute values.',
  'export.optimize.plugin.removeDeprecatedAttrs': 'Remove deprecated attributes',
  'export.optimize.plugin.removeDeprecatedAttrsHint':
    'Removes attributes SVG no longer defines, when they have no effect.',
  'export.optimize.plugin.removeUnknownsAndDefaults': 'Remove unknown and default attributes',
  'export.optimize.plugin.removeUnknownsAndDefaultsHint':
    'Removes attributes SVG does not know and those set to their default value.',
  'export.optimize.plugin.removeNonInheritableGroupAttrs': 'Remove useless group attributes',
  'export.optimize.plugin.removeNonInheritableGroupAttrsHint':
    'Removes attributes on groups that their children cannot inherit.',
  'export.optimize.plugin.removeUselessStrokeAndFill': 'Remove useless stroke and fill',
  'export.optimize.plugin.removeUselessStrokeAndFillHint':
    'Removes stroke and fill settings that draw nothing.',
  'export.optimize.plugin.cleanupEnableBackground': 'Remove enable-background',
  'export.optimize.plugin.cleanupEnableBackgroundHint':
    'Removes the old enable-background attribute where no filter needs it.',
  'export.optimize.plugin.removeEmptyAttrs': 'Remove empty attributes',
  'export.optimize.plugin.removeEmptyAttrsHint': 'Removes attributes with an empty value.',
  'export.optimize.plugin.removeUnusedNS': 'Remove unused namespaces',
  'export.optimize.plugin.removeUnusedNSHint': 'Removes namespace declarations nothing uses.',
  'export.optimize.plugin.sortAttrs': 'Sort attributes',
  'export.optimize.plugin.sortAttrsHint':
    'Writes attributes in a fixed order so the file compresses better.',
  'export.optimize.plugin.removeXlink': 'Use href instead of xlink:href',
  'export.optimize.plugin.removeXlinkHint':
    'Writes links as plain href, which current browsers read. Very old viewers need xlink:href.',
}

export type OptimizeKey = keyof typeof optimizeEnglish
