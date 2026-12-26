import { useState } from 'react'
import type { ListDto, ListItemDto } from '@shared/types'
import { useListMutations, useLists, useWallNote, useWallNoteMutation } from '../api/hooks'
import { Card, CheckCircle, EmptyNote, GhostButton, PrimaryButton, SectionLabel, TextInput } from '../components/ui'

const LIST_COLORS = ['#46A758', '#0091FF', '#FFB224', '#6E56CF', '#E5484D', '#D95B3A']

function WallNoteCard() {
  const note = useWallNote()
  const mutation = useWallNoteMutation()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const text = note.data?.text ?? ''
  return (
    <Card>
      <div className="mb-1 flex items-center gap-2">
        <h2 className="flex-1 font-display text-xl font-semibold">Family note</h2>
        {!editing && (
          <GhostButton
            onClick={() => {
              setDraft(text)
              setEditing(true)
            }}
          >
            Edit
          </GhostButton>
        )}
      </div>
      {editing ? (
        <div className="flex flex-col gap-2">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="min-h-20 w-full rounded-xl border border-line bg-paper p-2 text-base font-semibold outline-none focus:border-ember"
            placeholder="Where are the keys?"
          />
          <div className="flex gap-2">
            <GhostButton onClick={() => setEditing(false)}>Cancel</GhostButton>
            <PrimaryButton
              onClick={() => {
                mutation.mutate({ text: draft })
                setEditing(false)
              }}
            >
              Save
            </PrimaryButton>
          </div>
        </div>
      ) : (
        <p className="whitespace-pre-wrap text-base font-semibold text-ink-soft">
          {text || 'No note yet — tap Edit to leave one for the family.'}
        </p>
      )}
    </Card>
  )
}

export function ListsPage() {
  const { data: lists = [], isPending } = useLists()
  const mutations = useListMutations()
  const [newName, setNewName] = useState('')
  const [adding, setAdding] = useState(false)

  const createList = (): void => {
    const name = newName.trim()
    if (!name) return
    mutations.create.mutate({ name, color: LIST_COLORS[lists.length % LIST_COLORS.length], kind: 'custom' })
    setNewName('')
    setAdding(false)
  }

  return (
    <div className="flex flex-col gap-4">
      <WallNoteCard />
      {isPending && <EmptyNote>Loading…</EmptyNote>}
      {!isPending && lists.length === 0 && <EmptyNote>No lists yet — create the first one below.</EmptyNote>}
      {lists.map((list) => (
        <ListCard key={list.id} list={list} mutations={mutations} />
      ))}

      {adding ? (
        <Card>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              createList()
            }}
          >
            <TextInput value={newName} onChange={setNewName} placeholder="List name" autoFocus />
            <PrimaryButton type="submit" disabled={!newName.trim()}>
              Create
            </PrimaryButton>
          </form>
        </Card>
      ) : (
        <GhostButton onClick={() => setAdding(true)}>+ New list</GhostButton>
      )}
    </div>
  )
}

function ListCard({ list, mutations }: { list: ListDto; mutations: ReturnType<typeof useListMutations> }) {
  const [text, setText] = useState('')
  const [showDone, setShowDone] = useState(false)
  const [addingSectionName, setAddingSectionName] = useState('')
  const [showAddSection, setShowAddSection] = useState(false)
  const [editingSection, setEditingSection] = useState<{ id: string; name: string } | null>(null)
  const [addingToSection, setAddingToSection] = useState<string | null>(null)
  const [sectionItemText, setSectionItemText] = useState('')

  const unsectionedUnchecked = list.items.filter((i) => !i.checked && !i.sectionId)
  const unsectionedChecked = list.items.filter((i) => i.checked && !i.sectionId)
  const totalChecked = list.items.filter((i) => i.checked).length

  const add = (sectionId?: string | null): void => {
    const t = sectionId ? sectionItemText.trim() : text.trim()
    if (!t) return
    mutations.addItem.mutate({ listId: list.id, text: t, sectionId: sectionId ?? null })
    if (sectionId) {
      setSectionItemText('')
      setAddingToSection(null)
    } else {
      setText('')
    }
  }

  const addSection = (): void => {
    const name = addingSectionName.trim()
    if (!name) return
    mutations.addSection.mutate({ listId: list.id, name })
    setAddingSectionName('')
    setShowAddSection(false)
  }

  const saveSection = (): void => {
    if (!editingSection) return
    const name = editingSection.name.trim()
    if (!name) return
    mutations.updateSection.mutate({ id: editingSection.id, name })
    setEditingSection(null)
  }

  return (
    <Card>
      <div className="mb-1 flex items-center gap-2.5">
        <span className="h-3.5 w-3.5 shrink-0 rounded-full" style={{ backgroundColor: list.color }} />
        <h2 className="flex-1 truncate font-display text-xl font-semibold">{list.name}</h2>
        <GhostButton onClick={() => shareList(list)}>Share</GhostButton>
        {totalChecked > 0 && (
          <button
            type="button"
            onClick={() => mutations.clearChecked.mutate({ listId: list.id })}
            className="pressable rounded-lg px-2 py-1 text-sm font-extrabold text-ink-faint"
          >
            Clear {totalChecked} done
          </button>
        )}
      </div>

      {/* Unsectioned items */}
      {unsectionedUnchecked.map((item) => (
        <ListItemRow key={item.id} item={item} list={list} mutations={mutations} />
      ))}
      {unsectionedUnchecked.length === 0 && unsectionedChecked.length > 0 && list.sections.length === 0 && (
        <p className="py-2 text-sm font-bold text-ink-faint">All done! 🎉</p>
      )}

      {/* Sections */}
      {list.sections.map((section) => {
        const sectionItems = list.items.filter((i) => i.sectionId === section.id)
        const sectionUnchecked = sectionItems.filter((i) => !i.checked)
        const sectionChecked = sectionItems.filter((i) => i.checked)

        return (
          <div key={section.id} className="mt-4 border-t border-line/60 pt-3">
            {editingSection?.id === section.id ? (
              <div className="mb-2 flex items-center gap-2">
                <TextInput
                  value={editingSection.name}
                  onChange={(name) => setEditingSection({ ...editingSection, name })}
                  placeholder="Section name"
                  autoFocus
                />
                <PrimaryButton onClick={saveSection} disabled={!editingSection.name.trim()}>
                  Save
                </PrimaryButton>
                <GhostButton onClick={() => setEditingSection(null)}>Cancel</GhostButton>
              </div>
            ) : (
              <div className="mb-2 flex items-center gap-2">
                <SectionLabel>{section.name}</SectionLabel>
                <span className="flex-1" />
                <button
                  type="button"
                  onClick={() => setEditingSection({ id: section.id, name: section.name })}
                  className="pressable text-xs font-bold text-ink-faint"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => mutations.removeSection.mutate({ id: section.id })}
                  className="pressable text-xs font-bold text-ink-faint"
                >
                  Delete
                </button>
              </div>
            )}

            {sectionUnchecked.map((item) => (
              <ListItemRow key={item.id} item={item} list={list} mutations={mutations} />
            ))}
            {sectionUnchecked.length === 0 && sectionChecked.length === 0 && (
              <p className="py-1 text-sm font-semibold text-ink-faint">Empty section</p>
            )}

            {/* Add item to section */}
            {addingToSection === section.id ? (
              <form
                className="mt-2 flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  add(section.id)
                }}
              >
                <TextInput value={sectionItemText} onChange={setSectionItemText} placeholder="Add item" autoFocus />
                <PrimaryButton type="submit" disabled={!sectionItemText.trim()}>
                  Add
                </PrimaryButton>
                <GhostButton onClick={() => { setAddingToSection(null); setSectionItemText('') }}>Cancel</GhostButton>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setAddingToSection(section.id)}
                className="pressable mt-1 text-sm font-bold text-ink-faint"
              >
                + Add item
              </button>
            )}

            {/* Show checked items in section */}
            {showDone && sectionChecked.map((item) => (
              <div key={item.id} className="flex items-center opacity-60">
                <CheckCircle
                  checked
                  color={list.color}
                  onTap={() => mutations.toggleItem.mutate({ id: item.id })}
                  label={`Uncheck ${item.text}`}
                />
                <span className="min-w-0 flex-1 truncate py-2 text-base font-semibold line-through">{item.text}</span>
              </div>
            ))}
          </div>
        )
      })}

      {/* Show/hide done items toggle */}
      {totalChecked > 0 && (
        <button
          type="button"
          onClick={() => setShowDone((v) => !v)}
          className="pressable mt-3 text-sm font-extrabold text-ink-faint"
        >
          {showDone ? 'Hide' : 'Show'} {totalChecked} done
        </button>
      )}
      {showDone && unsectionedChecked.map((item) => (
        <div key={item.id} className="flex items-center opacity-60">
          <CheckCircle
            checked
            color={list.color}
            onTap={() => mutations.toggleItem.mutate({ id: item.id })}
            label={`Uncheck ${item.text}`}
          />
          <span className="min-w-0 flex-1 truncate py-2 text-base font-semibold line-through">{item.text}</span>
        </div>
      ))}

      {/* Add item form (unsectioned) */}
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <TextInput value={text} onChange={setText} placeholder="Add an item" />
        <PrimaryButton type="submit" disabled={!text.trim()}>
          Add
        </PrimaryButton>
      </form>

      {/* Add section */}
      {showAddSection ? (
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            addSection()
          }}
        >
          <TextInput value={addingSectionName} onChange={setAddingSectionName} placeholder="Section name" autoFocus />
          <PrimaryButton type="submit" disabled={!addingSectionName.trim()}>
            Add section
          </PrimaryButton>
          <GhostButton onClick={() => { setShowAddSection(false); setAddingSectionName('') }}>Cancel</GhostButton>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setShowAddSection(true)}
          className="pressable mt-3 text-sm font-bold text-ember"
        >
          + Add section
        </button>
      )}
    </Card>
  )
}

function ListItemRow({
  item,
  list,
  mutations
}: {
  item: ListItemDto
  list: ListDto
  mutations: ReturnType<typeof useListMutations>
}) {
  const [showMoveMenu, setShowMoveMenu] = useState(false)

  return (
    <div className="group flex items-center border-b border-line/60 last:border-0">
      <CheckCircle
        checked={false}
        color={list.color}
        onTap={() => mutations.toggleItem.mutate({ id: item.id })}
        label={`Check off ${item.text}`}
      />
      <span className="min-w-0 flex-1 truncate py-2 text-base font-semibold">{item.text}</span>

      {/* Move to section menu */}
      {list.sections.length > 0 && (
        <div className="relative">
          <button
            type="button"
            onClick={() => setShowMoveMenu(!showMoveMenu)}
            className="pressable rounded px-2 py-1 text-xs font-bold text-ink-faint opacity-0 transition-opacity group-hover:opacity-100"
          >
            Move
          </button>
          {showMoveMenu && (
            <div className="absolute right-0 top-full z-10 mt-1 rounded-xl border border-line bg-paper p-2 shadow-lg">
              {item.sectionId && (
                <button
                  type="button"
                  onClick={() => {
                    mutations.moveItem.mutate({ itemId: item.id, sectionId: null })
                    setShowMoveMenu(false)
                  }}
                  className="pressable block w-full rounded-lg px-3 py-2 text-left text-sm font-semibold hover:bg-paper-deep"
                >
                  Unsectioned
                </button>
              )}
              {list.sections
                .filter((s) => s.id !== item.sectionId)
                .map((section) => (
                  <button
                    key={section.id}
                    type="button"
                    onClick={() => {
                      mutations.moveItem.mutate({ itemId: item.id, sectionId: section.id })
                      setShowMoveMenu(false)
                    }}
                    className="pressable block w-full rounded-lg px-3 py-2 text-left text-sm font-semibold hover:bg-paper-deep"
                  >
                    {section.name}
                  </button>
                ))}
            </div>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={() => mutations.removeItem.mutate({ id: item.id })}
        className="pressable rounded px-2 py-1 text-lg font-bold text-ink-faint opacity-0 transition-opacity group-hover:opacity-100"
        aria-label={`Delete ${item.text}`}
      >
        ×
      </button>
    </div>
  )
}


/** Share the unchecked items as plain text — the shopper's shopping list. */
function shareList(list: ListDto): void {
  const items: string[] = []

  const unsectioned = list.items.filter((i) => !i.checked && !i.sectionId)
  for (const item of unsectioned) items.push(`• ${item.text}`)

  for (const section of list.sections) {
    const sectionItems = list.items.filter((i) => !i.checked && i.sectionId === section.id)
    if (sectionItems.length > 0) {
      items.push(`\n${section.name}:`)
      for (const item of sectionItems) items.push(`• ${item.text}`)
    }
  }

  const text = `${list.name} (${list.items.filter((i) => !i.checked).length})\n\n${items.join('\n')}`
  if (navigator.share) {
    void navigator.share({ title: list.name, text }).catch(() => undefined)
  } else {
    void navigator.clipboard?.writeText(text)
  }
}
