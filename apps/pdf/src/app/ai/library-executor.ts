// SPDX-License-Identifier: Apache-2.0
/**
 * The PDF agent's library pictures and SVG assets (docs/spec/agent-editors.md, Library
 * pictures and SVG assets in Docs and PDF): `picture_search` and `svg_asset_search` as read
 * operations, and the picture a `pdf_image_insert` or `pdf_image_replace` names: an
 * attachment, a library picture (`name`) or an SVG asset (`asset`), decoded as Edit ›
 * Image's Image library… and SVG library… decode them (an SVG rasterised). The catalog
 * lists the searches' definitions at once; their code (the image editor's and the SVG
 * editor's) loads on the first call, never in the editor's first open (kindBuild's
 * `onUseAfterOpen` keeps it for a first offline call).
 */
import type { AgentToolDef } from '@gladoffice/platform';
import {
  SVG_ASSET_SEARCH_TOOL,
  pictureSearchTool,
} from '@gladoffice/platform/library-search-tools';
import { decodeImageForEmbed } from '@/engine/text/util/imagePicking';
import { lang } from '@/app/i18n.svelte';
import { attachedImage } from './image-attachment';
import type { PdfOpContext, PdfOpDefinition } from './ops';
import { PdfAgentFailure } from './page-executor';

const MAX_PIXELS = 16 * 1024 * 1024;

const pictureSearch = () => import('@gladoffice/image-editor/picture-search-tool');
const svgAssets = () => import('@gladoffice/svg/asset-tools');

/**
 * a shared search's definition, every field kept, closed to them (the PDF catalog's rule),
 * its words at most 512 characters (no search work for a pasted page; review r7)
 */
const closed = (tool: AgentToolDef): AgentToolDef => {
  const schema = tool.inputSchema as { properties: Record<string, object> };
  return {
    ...tool,
    inputSchema: {
      ...tool.inputSchema,
      properties: { ...schema.properties, query: { type: 'string', maxLength: 512 } },
      additionalProperties: false,
    },
  };
};

function search(
  tool: AgentToolDef,
  run: (input: Record<string, unknown>) => Promise<object | { error: string }>,
): PdfOpDefinition {
  return {
    tool: closed(tool),
    // only for a picture the PDF may take: a PDF that may not change offers no search
    needs: ['modify'],
    effect: 'read',
    async execute(input) {
      const found = await run(input);
      if ('error' in found) throw new PdfAgentFailure('invalid', String(found.error));
      return { output: JSON.stringify(found) };
    },
  };
}

export const PDF_LIBRARY_OPS: readonly PdfOpDefinition[] = [
  search(
    pictureSearchTool('pdf_image_insert {name} or pdf_image_replace {name}').tool,
    async (input) => (await pictureSearch()).searchLibraryPictures(input),
  ),
  // a short first sentence: the catalog shows only that until the guide is read
  search(
    {
      ...SVG_ASSET_SEARCH_TOOL.tool,
      description: `Find GladOffice SVG assets by words in any language. ${SVG_ASSET_SEARCH_TOOL.tool.description}`,
    },
    async (input) => (await svgAssets()).searchSvgAssetHits(input, lang()),
  ),
];

/** the picture fields `pdf_image_insert` and `pdf_image_replace` take, exactly one given */
export const PICTURE_SOURCE = {
  name: {
    type: 'string',
    maxLength: 512,
    description: 'From picture_search.',
  },
  asset: {
    type: 'string',
    maxLength: 512,
    description: 'From svg_asset_search.',
  },
};

/** RGBA pixels (and JPEG bytes) of the picture `input` names, decoded as Insert image does. */
export async function sourceImage(context: PdfOpContext, input: Record<string, unknown>) {
  const given = (['attachment', 'name', 'asset'] as const).filter(
    (key) => input[key] !== undefined,
  );
  if (given.length !== 1)
    throw new PdfAgentFailure('invalid', 'Give exactly one of attachment, name or asset.');
  if (given[0] === 'attachment') return attachedImage(context, input.attachment as number);
  let file: File;
  if (given[0] === 'name') {
    const found = await (await pictureSearch()).libraryPictureFile(input.name);
    if ('error' in found) throw new PdfAgentFailure('invalid', found.error);
    file = new File([found.bytes as BlobPart], `${found.title}.webp`, { type: found.mimeType });
  } else {
    const found = await (await svgAssets()).svgAssetById(input.asset, lang());
    if ('error' in found) throw new PdfAgentFailure('invalid', found.error);
    file = new File([found.text], found.name, { type: 'image/svg+xml' });
  }
  context.guard.assertCurrent();
  let picked;
  try {
    picked = await decodeImageForEmbed(file);
  } catch {
    throw new PdfAgentFailure('invalid', `${file.name} is not a readable picture.`);
  }
  context.guard.assertCurrent();
  const { rgba, width, height } = picked.decoded;
  if (width < 1 || height < 1 || width * height > MAX_PIXELS)
    throw new PdfAgentFailure('invalid', `${file.name} is too large a picture.`);
  return { rgba, width, height, ...(picked.jpegBytes ? { jpeg: picked.jpegBytes } : {}) };
}
