import { and, asc, eq, isNull, max } from 'drizzle-orm'
import { DateTime } from 'luxon'
import type { AppDb } from '../db/client'
import { listItems, lists, listSections } from '../db/schema'
import { uuidv7 } from '@shared/uuid'
import { isoUtc } from '@shared/dates'
import type { ListDto, ListItemDto, ListKind, ListSectionDto } from '@shared/types'
import { notFound } from './errors'

function itemDto(row: typeof listItems.$inferSelect): ListItemDto {
  return { id: row.id, text: row.text, checked: row.checked, sortOrder: row.sortOrder, sectionId: row.sectionId }
}

function sectionDto(row: typeof listSections.$inferSelect): ListSectionDto {
  return { id: row.id, name: row.name, sortOrder: row.sortOrder }
}

export function createListsService(db: AppDb) {
  function getAll(): ListDto[] {
    const listRows = db
      .select()
      .from(lists)
      .where(isNull(lists.deletedAt))
      .orderBy(asc(lists.sortOrder), asc(lists.name))
      .all()
    if (listRows.length === 0) return []

    const sectionRows = db.select().from(listSections).orderBy(asc(listSections.sortOrder), asc(listSections.name)).all()
    const byListSections = new Map<string, ListSectionDto[]>()
    for (const section of sectionRows) {
      const arr = byListSections.get(section.listId) ?? []
      arr.push(sectionDto(section))
      byListSections.set(section.listId, arr)
    }

    const itemRows = db.select().from(listItems).orderBy(asc(listItems.sortOrder), asc(listItems.createdAt)).all()
    const byList = new Map<string, ListItemDto[]>()
    for (const item of itemRows) {
      const arr = byList.get(item.listId) ?? []
      arr.push(itemDto(item))
      byList.set(item.listId, arr)
    }

    return listRows.map((l) => {
      const items = byList.get(l.id) ?? []
      const sections = byListSections.get(l.id) ?? []
      items.sort((a, b) => Number(a.checked) - Number(b.checked))
      return { id: l.id, name: l.name, color: l.color, kind: l.kind, sections, items }
    })
  }

  function create(input: { name: string; color: string; kind: ListKind }): ListDto {
    const id = uuidv7()
    const [{ value: maxSort }] = db.select({ value: max(lists.sortOrder) }).from(lists).all()
    db.insert(lists)
      .values({ id, name: input.name, color: input.color, kind: input.kind, sortOrder: (maxSort ?? 0) + 1 })
      .run()
    return { id, name: input.name, color: input.color, kind: input.kind, sections: [], items: [] }
  }

  function update(input: { id: string; name?: string; color?: string }): ListDto {
    const patch: Partial<typeof lists.$inferInsert> = {}
    if (input.name !== undefined) patch.name = input.name
    if (input.color !== undefined) patch.color = input.color
    const result = db
      .update(lists)
      .set(patch)
      .where(and(eq(lists.id, input.id), isNull(lists.deletedAt)))
      .run()
    if (result.changes === 0) throw notFound('List')
    const all = getAll()
    return all.find((l) => l.id === input.id)!
  }

  function remove(id: string): void {
    const result = db
      .update(lists)
      .set({ deletedAt: isoUtc(DateTime.utc()) })
      .where(and(eq(lists.id, id), isNull(lists.deletedAt)))
      .run()
    if (result.changes === 0) throw notFound('List')
  }

  function addItem(listId: string, text: string, sectionId?: string | null): ListItemDto {
    const [list] = db.select().from(lists).where(and(eq(lists.id, listId), isNull(lists.deletedAt))).all()
    if (!list) throw notFound('List')

    if (sectionId) {
      const [section] = db.select().from(listSections).where(and(eq(listSections.id, sectionId), eq(listSections.listId, listId))).all()
      if (!section) throw notFound('Section')
    }

    const [{ value: maxSort }] = db
      .select({ value: max(listItems.sortOrder) })
      .from(listItems)
      .where(eq(listItems.listId, listId))
      .all()
    const id = uuidv7()
    const resolvedSectionId = sectionId ?? null
    const row: typeof listItems.$inferInsert = {
      id,
      listId,
      sectionId: resolvedSectionId,
      text,
      checked: false,
      sortOrder: (maxSort ?? 0) + 1,
      createdAt: isoUtc(DateTime.utc())
    }
    db.insert(listItems).values(row).run()
    return { id, text, checked: false, sortOrder: row.sortOrder!, sectionId: resolvedSectionId }
  }

  function toggleItem(id: string): void {
    const [item] = db.select().from(listItems).where(eq(listItems.id, id)).all()
    if (!item) throw notFound('Item')
    db.update(listItems)
      .set({ checked: !item.checked, checkedAt: item.checked ? null : isoUtc(DateTime.utc()) })
      .where(eq(listItems.id, id))
      .run()
  }

  function removeItem(id: string): void {
    const result = db.delete(listItems).where(eq(listItems.id, id)).run()
    if (result.changes === 0) throw notFound('Item')
  }

  function clearChecked(listId: string): void {
    db.delete(listItems).where(and(eq(listItems.listId, listId), eq(listItems.checked, true))).run()
  }

  function addSection(listId: string, name: string): ListSectionDto {
    const [list] = db.select().from(lists).where(and(eq(lists.id, listId), isNull(lists.deletedAt))).all()
    if (!list) throw notFound('List')
    const [{ value: maxSort }] = db
      .select({ value: max(listSections.sortOrder) })
      .from(listSections)
      .where(eq(listSections.listId, listId))
      .all()
    const id = uuidv7()
    const row: typeof listSections.$inferInsert = {
      id,
      listId,
      name,
      sortOrder: (maxSort ?? 0) + 1,
      createdAt: isoUtc(DateTime.utc())
    }
    db.insert(listSections).values(row).run()
    return { id, name, sortOrder: row.sortOrder! }
  }

  function updateSection(id: string, name: string): ListSectionDto {
    const result = db.update(listSections).set({ name }).where(eq(listSections.id, id)).run()
    if (result.changes === 0) throw notFound('Section')
    const [section] = db.select().from(listSections).where(eq(listSections.id, id)).all()
    return sectionDto(section)
  }

  function removeSection(id: string): void {
    const result = db.delete(listSections).where(eq(listSections.id, id)).run()
    if (result.changes === 0) throw notFound('Section')
  }

  function moveItemToSection(itemId: string, sectionId: string | null): void {
    const [item] = db.select().from(listItems).where(eq(listItems.id, itemId)).all()
    if (!item) throw notFound('Item')

    if (sectionId) {
      const [section] = db.select().from(listSections).where(and(eq(listSections.id, sectionId), eq(listSections.listId, item.listId))).all()
      if (!section) throw notFound('Section')
    }

    db.update(listItems).set({ sectionId }).where(eq(listItems.id, itemId)).run()
  }

  return { getAll, create, update, remove, addItem, toggleItem, removeItem, clearChecked, addSection, updateSection, removeSection, moveItemToSection }
}

export type ListsService = ReturnType<typeof createListsService>
