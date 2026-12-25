import { BlockNoteEditor, BlockNoteSchema, createHeadingBlockSpec, defaultBlockSpecs } from '@blocknote/core'
import { type DefaultSuggestionItem, filterSuggestionItems, getDefaultSlashMenuItems } from '@blocknote/core/extensions'
import { en } from '@blocknote/core/locales'
import { BlockNoteView } from '@blocknote/mantine'
import '@blocknote/mantine/style.css'
import {
  FormattingToolbar,
  FormattingToolbarController,
  getFormattingToolbarItems,
  SideMenuController,
  SuggestionMenuController,
} from '@blocknote/react'
import {
  Heading1,
  Heading2,
  Heading3,
  Image,
  List,
  ListChecks,
  ListCollapse,
  ListOrdered,
  type LucideIcon,
  Minus,
  SquareCode,
  Table,
  TextQuote,
  Type,
} from 'lucide-react'
import { type Ref, useImperativeHandle, useState } from 'react'
import type { Note } from '@shared/types'
import { openLink } from '../../lib/links'
import './editor.css'
import type { NoteText } from './noteSaver'

// Sound, video and other files have nowhere to live yet, so the editor does not offer them.
const { audio: _, video: __, file: ___, ...blockSpecs } = defaultBlockSpecs
const schema = BlockNoteSchema.create({
  blockSpecs: { ...blockSpecs, heading: createHeadingBlockSpec({ levels: [1, 2, 3], allowToggleHeadings: false }) },
})
type Editor = typeof schema.BlockNoteEditor
type Blocks = (typeof schema.PartialBlock)[]

const menu = en.slash_menu
const dictionary = {
  ...en,
  placeholders: { ...en.placeholders, default: 'Write, or press / for lists, headings and more' },
  slash_menu: {
    ...menu,
    paragraph: { ...menu.paragraph, title: 'Text' },
    check_list: { ...menu.check_list, title: 'Checklist' },
    bullet_list: { ...menu.bullet_list, title: 'Bullet list' },
    numbered_list: { ...menu.numbered_list, title: 'Numbered list' },
    toggle_list: { ...menu.toggle_list, title: 'Toggle list' },
    code_block: { ...menu.code_block, title: 'Code' },
  },
}

/** What the / menu offers, in this order. */
const slashMenu: [DefaultSuggestionItem['key'], LucideIcon][] = [
  ['paragraph', Type],
  ['check_list', ListChecks],
  ['bullet_list', List],
  ['numbered_list', ListOrdered],
  ['toggle_list', ListCollapse],
  ['heading', Heading1],
  ['heading_2', Heading2],
  ['heading_3', Heading3],
  ['code_block', SquareCode],
  ['quote', TextQuote],
  ['table', Table],
  ['image', Image],
  ['divider', Minus],
]

const slashItems = (editor: Editor) => {
  const items = getDefaultSlashMenuItems(editor)
  return slashMenu.flatMap(([key, Icon]) =>
    items
      .filter((item) => item.key === key)
      .map((item) => ({ ...item, group: undefined, size: 'small' as const, icon: <Icon size={16} /> })),
  )
}

const Toolbar = () => (
  <FormattingToolbar>
    {getFormattingToolbarItems().filter(({ key }) => !key?.startsWith('textAlign'))}
  </FormattingToolbar>
)

/** The drag handle sits level with the first line of its block, whatever the size of the text. */
const besideFirstLine = {
  name: 'besideFirstLine',
  fn: ({ y, elements }: { y: number; elements: { reference: Element | { contextElement?: Element } } }) => {
    const { reference } = elements
    const block = reference instanceof Element ? reference : reference.contextElement
    const line = block?.querySelector('.bn-inline-content')
    if (!block || !line) return {}
    const lineHeight = parseFloat(getComputedStyle(line).lineHeight)
    const middle = line.getBoundingClientRect().top - block.getBoundingClientRect().top + lineHeight / 2
    return { y: y + middle - 15 }
  },
}

/** Keeps a picture inside the note, scaled down so that saving stays quick. */
async function embedPicture(file: File): Promise<string> {
  const picture = await createImageBitmap(file)
  const scale = Math.min(1, 1600 / Math.max(picture.width, picture.height))
  const canvas = new OffscreenCanvas(Math.round(picture.width * scale), Math.round(picture.height * scale))
  canvas.getContext('2d')!.drawImage(picture, 0, 0, canvas.width, canvas.height)
  const small = await canvas.convertToBlob({ type: 'image/webp', quality: 0.85 })
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.readAsDataURL(small)
  })
}

const converter = BlockNoteEditor.create({ schema })

/** Notes without blocks were written by the assistant, in Markdown. */
const fromMarkdown = (markdown: string): Blocks =>
  converter.tryParseMarkdownToBlocks(
    markdown
      .replace(/^#{4,6} /gm, '### ')
      // A picture from the web would be fetched as soon as the note opens, and its address can carry data out.
      .replace(/!\[([^\]]*)\]\((https?:[^)]*)\)/g, '[$1]($2)'),
  )

function createEditor(note: NoteText): Editor {
  const create = (blocks: Blocks) =>
    BlockNoteEditor.create({
      schema,
      dictionary,
      initialContent: blocks.length > 0 ? blocks : undefined,
      uploadFile: embedPicture,
      links: {
        onClick: (event) => {
          const link = (event.target as Element).closest('a')
          if (link) openLink(link.href)
        },
      },
      domAttributes: { editor: { 'aria-label': 'Note text' } },
    })
  if (note.blocks) {
    try {
      return create(JSON.parse(note.blocks) as Blocks)
    } catch (error) {
      // Written by a newer version, or damaged. The Markdown copy still has the words.
      console.error('The note could not be opened as blocks:', error)
    }
  }
  return create(fromMarkdown(note.markdown))
}

const textOf = (editor: Editor): NoteText => ({
  blocks: JSON.stringify(editor.document),
  // The Markdown is for searching and for the assistant, where the bytes of a picture would only be in the way.
  markdown: editor.blocksToMarkdownLossy().replace(/\(data:[^)]*\)/g, '()').trim(),
})

/** What was added to the end of a note elsewhere, or null when it was changed in another way. */
function addition(now: NoteText, before: NoteText): Blocks | null {
  if (now.blocks && before.blocks) {
    const [blocks, earlier] = [now, before].map((text) => JSON.parse(text.blocks) as Blocks) as [Blocks, Blocks]
    const same = JSON.stringify(blocks.slice(0, earlier.length)) === JSON.stringify(earlier)
    return same ? blocks.slice(earlier.length) : null
  }
  const earlier = before.markdown.trimEnd()
  return !now.blocks && now.markdown.startsWith(earlier) ? fromMarkdown(now.markdown.slice(earlier.length)) : null
}

export interface NoteEditorHandle {
  focus: () => void
  /** Adds what was appended elsewhere, leaving the cursor where it is. False when the text changed in another way. */
  append: (now: NoteText, before: NoteText) => boolean
}

export default function NoteEditor({
  note,
  onChange,
  ref,
}: {
  /** Read once. Give the component a new key to show another version. */
  note: Note
  onChange: (read: () => NoteText) => void
  ref: Ref<NoteEditorHandle>
}) {
  const [editor] = useState(() => createEditor(note))
  useImperativeHandle(ref, () => ({
    focus: () => {
      editor.setTextCursorPosition(editor.document[0]!, 'start')
      editor.focus()
    },
    append: (now, before) => {
      const blocks = addition(now, before)
      if (blocks?.length) editor.insertBlocks(blocks, editor.document.at(-1)!, 'after')
      return blocks !== null
    },
  }))
  return (
    <BlockNoteView
      editor={editor}
      className="note-editor"
      onChange={() => onChange(() => textOf(editor))}
      formattingToolbar={false}
      slashMenu={false}
      sideMenu={false}
      emojiPicker={false}
    >
      <FormattingToolbarController formattingToolbar={Toolbar} />
      <SuggestionMenuController
        triggerCharacter="/"
        shouldOpen={(state) => !state.selection.$from.parent.type.isInGroup('tableContent')}
        getItems={async (query) => filterSuggestionItems(slashItems(editor), query)}
      />
      <SideMenuController floatingUIOptions={{ useFloatingOptions: { middleware: [besideFirstLine] } }} />
    </BlockNoteView>
  )
}
