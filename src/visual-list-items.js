import { Extension, InputRule } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { closeHistory } from '@tiptap/pm/history';
import { canJoin } from '@tiptap/pm/transform';
import { bulletListInputRegex, orderedListInputRegex } from '@tiptap/extension-list';

const LIST_TYPES = new Set(['bulletList', 'orderedList', 'taskList']);

function currentItem(transaction) {
  const { $from, $to } = transaction.selection;
  if (!$from.sameParent($to) || $from.depth < 3) return null;
  const item = $from.node(-1);
  if (!['taskItem', 'listItem'].includes(item.type.name)) return null;
  return { item, list: $from.node(-2), itemPos: $from.before(-1), listPos: $from.before(-2) };
}

function selectedSiblingItems(transaction) {
  const { $from, $to } = transaction.selection;
  const maxDepth = Math.min($from.depth, $to.depth);
  let sharedDepth = -1;
  for (let depth = maxDepth; depth >= 0; depth--) {
    if (depth === 0 || ($from.before(depth) === $to.before(depth) && $from.node(depth) === $to.node(depth))) {
      sharedDepth = depth;
      break;
    }
  }
  if (sharedDepth < 0) return null;
  const shared = $from.node(sharedDepth);
  const sharedPos = sharedDepth === 0 ? 0 : $from.before(sharedDepth);
  if (LIST_TYPES.has(shared.type.name)) {
    if (sharedDepth >= $from.depth || sharedDepth >= $to.depth) return null;
    const startIndex = $from.index(sharedDepth);
    const endIndex = $to.index(sharedDepth);
    return {
      lists: [{ list: shared, listPos: sharedPos, startIndex: Math.min(startIndex, endIndex), endIndex: Math.max(startIndex, endIndex) }],
      allSameType: name => shared.type.name === name,
    };
  }
  if (sharedDepth < $from.depth && sharedDepth < $to.depth) {
    const startChild = Math.min($from.index(sharedDepth), $to.index(sharedDepth));
    const endChild = Math.max($from.index(sharedDepth), $to.index(sharedDepth));
    if (startChild < endChild) {
      const lists = [];
      let offset = sharedDepth === 0 ? 0 : sharedPos + 1;
      let validSiblingLists = true;
      for (let i = 0; i <= endChild; i++) {
        const child = shared.child(i);
        if (i >= startChild) {
          if (!LIST_TYPES.has(child.type.name)) {
            validSiblingLists = false;
            break;
          }
          const startPos = Math.max(transaction.selection.from, offset + 1);
          const endPos = Math.min(transaction.selection.to, offset + child.nodeSize - 1);
          let itemOffset = offset + 1;
          let firstIdx = child.childCount;
          let lastIdx = -1;
          for (let j = 0; j < child.childCount; j++) {
            const item = child.child(j);
            const itemEnd = itemOffset + item.nodeSize;
            if (itemEnd > startPos && itemOffset < endPos) {
              firstIdx = Math.min(firstIdx, j);
              lastIdx = Math.max(lastIdx, j);
            }
            itemOffset = itemEnd;
          }
          if (firstIdx > lastIdx) {
            validSiblingLists = false;
            break;
          }
          lists.push({ list: child, listPos: offset, startIndex: firstIdx, endIndex: lastIdx });
        }
        offset += child.nodeSize;
      }
      if (validSiblingLists && lists.length) {
        return { lists, allSameType: name => lists.every(entry => entry.list.type.name === name) };
      }
    }
  }
  if (['listItem', 'taskItem'].includes(shared.type.name) && sharedDepth >= 1) {
    const parentList = $from.node(sharedDepth - 1);
    if (LIST_TYPES.has(parentList.type.name)) {
      const itemIndex = $from.index(sharedDepth - 1);
      return {
        lists: [{ list: parentList, listPos: $from.before(sharedDepth - 1), startIndex: itemIndex, endIndex: itemIndex }],
        allSameType: name => parentList.type.name === name,
      };
    }
  }
  return null;
}

function listSliceOffsets(list, startIndex, endIndex) {
  let startOffset = 0;
  for (let i = 0; i < startIndex; i++) startOffset += list.child(i).nodeSize;
  let endOffset = startOffset;
  for (let i = startIndex; i <= endIndex; i++) endOffset += list.child(i).nodeSize;
  return { startOffset, endOffset };
}

function listPiecesForRange(list, startOffset, endOffset) {
  const before = list.content.cut(0, startOffset);
  const after = list.content.cut(endOffset);
  const restart = list.type.name === 'orderedList' ? { ...list.attrs, start: 1 } : list.attrs;
  return {
    before: before.size ? list.copy(before) : null,
    after: after.size ? list.type.create(restart, after) : null,
  };
}

function listPieces({ list, item, itemPos, listPos }) {
  const offset = itemPos - listPos - 1;
  return listPiecesForRange(list, offset, offset + item.nodeSize);
}

function joinMatchingLists(transaction, position) {
  const { nodeBefore, nodeAfter } = transaction.doc.resolve(position);
  if (nodeBefore && nodeAfter && nodeBefore.type === nodeAfter.type &&
      nodeBefore.attrs.type === nodeAfter.attrs.type && canJoin(transaction.doc, position)) {
    transaction.join(position);
  }
}

function convertSiblingItems(transaction, selectionInfo, target, attributes) {
  const schema = transaction.doc.type.schema;
  const itemType = target === 'taskList' ? schema.nodes.taskItem : schema.nodes.listItem;
  const { anchor, head } = transaction.selection;
  const locateInSelection = pos => {
    for (let listIdx = 0; listIdx < selectionInfo.lists.length; listIdx++) {
      const entry = selectionInfo.lists[listIdx];
      let itemOffset = entry.listPos + 1;
      for (let i = 0; i < entry.list.childCount; i++) {
        const item = entry.list.child(i);
        if (i >= entry.startIndex && i <= entry.endIndex && pos >= itemOffset && pos <= itemOffset + item.nodeSize) {
          return { listIdx, itemOffsetInSlice: i - entry.startIndex, rel: pos - itemOffset };
        }
        itemOffset += item.nodeSize;
      }
    }
    return null;
  };
  const anchorLoc = locateInSelection(anchor);
  const headLoc = locateInSelection(head);
  const convertedStartSteps = [];

  for (let listIdx = selectionInfo.lists.length - 1; listIdx >= 0; listIdx--) {
    const { list, listPos, startIndex, endIndex } = selectionInfo.lists[listIdx];
    const { startOffset, endOffset } = listSliceOffsets(list, startIndex, endIndex);
    const { before, after } = listPiecesForRange(list, startOffset, endOffset);
    const convertedItems = [];
    for (let i = startIndex; i <= endIndex; i++) {
      const item = list.child(i);
      const children = [];
      item.forEach(child => children.push(child));
      if (children[0]?.type.name !== 'paragraph') children.unshift(schema.nodes.paragraph.create());
      const attrs = target === 'taskList' ? { checked: item.type.name === 'taskItem' ? Boolean(item.attrs?.checked) : false } : null;
      convertedItems.push(itemType.create(attrs, children));
    }
    const converted = schema.nodes[target].create(attributes, convertedItems);
    const convertedPos = listPos + (before?.nodeSize ?? 0);
    const stepFrom = transaction.steps.length;
    transaction.replaceWith(listPos, listPos + list.nodeSize, [before, converted, after].filter(Boolean));
    convertedStartSteps.unshift({ listIdx, convertedPos, stepFrom, convertedItems });
  }

  let rawAnchor = null;
  let rawHead = null;
  for (const info of convertedStartSteps) {
    const postReplaceMapping = transaction.mapping.slice(info.stepFrom + 1);
    const getPosFor = loc => {
      if (!loc || loc.listIdx !== info.listIdx) return null;
      let offset = info.convertedPos + 1;
      for (let i = 0; i < loc.itemOffsetInSlice; i++) offset += info.convertedItems[i].nodeSize;
      return postReplaceMapping.map(offset + Math.min(loc.rel, info.convertedItems[loc.itemOffsetInSlice].nodeSize - 1));
    };
    rawAnchor ??= getPosFor(anchorLoc);
    rawHead ??= getPosFor(headLoc);
  }

  const joinStep = transaction.steps.length;
  for (const info of [...convertedStartSteps].reverse()) {
    const mapAfter = transaction.mapping.slice(info.stepFrom + 1);
    const convPos = mapAfter.map(info.convertedPos);
    const convEnd = convPos + info.convertedItems.reduce((sum, item) => sum + item.nodeSize, 2);
    joinMatchingLists(transaction, convEnd);
    joinMatchingLists(transaction, convPos);
  }
  const joinMap = transaction.mapping.slice(joinStep);
  if (rawAnchor !== null && rawHead !== null) {
    const mappedA = Math.min(joinMap.map(rawAnchor), transaction.doc.content.size);
    const mappedH = Math.min(joinMap.map(rawHead), transaction.doc.content.size);
    transaction.setSelection(TextSelection.between(transaction.doc.resolve(mappedA), transaction.doc.resolve(mappedH)));
  }
}

function convertItem(transaction, target, attributes, checked) {
  const current = currentItem(transaction);
  const { item, list, itemPos, listPos } = current;
  const schema = list.type.schema;
  if (list.type.name === target) {
    if (target === 'taskList' && checked !== undefined) transaction.setNodeMarkup(itemPos, null, { ...item.attrs, checked });
    return;
  }
  const { from, to } = transaction.selection;
  const { before, after } = listPieces(current);
  const itemType = target === 'taskList' ? schema.nodes.taskItem : schema.nodes.listItem;
  const converted = schema.nodes[target].create(attributes, itemType.create({ ...item.attrs, checked }, item.content));
  const convertedPos = listPos + (before?.nodeSize ?? 0);
  transaction.replaceWith(listPos, listPos + list.nodeSize, [before, converted, after].filter(Boolean));
  const shift = convertedPos + 1 - itemPos;
  transaction.setSelection(TextSelection.create(transaction.doc, from + shift, to + shift));
  joinMatchingLists(transaction, convertedPos + converted.nodeSize);
  joinMatchingLists(transaction, convertedPos);
}

// The first item of a different list has no preceding sibling inside its own
// wrapper. Tab nests that item under the adjacent list's last item instead.
export function indentAcrossListBoundary(editor) {
  const transaction = editor.state.tr;
  const current = currentItem(transaction);
  if (!current || !transaction.selection.empty || current.itemPos !== current.listPos + 1) return false;
  const { list, item, listPos, itemPos } = current;
  const previous = transaction.doc.resolve(listPos).nodeBefore;
  if (!previous || !['bulletList', 'orderedList', 'taskList'].includes(previous.type.name)) return false;
  const { after } = listPieces(current);
  const offset = transaction.selection.from - itemPos;
  const insertPos = listPos - 2;
  transaction.replaceWith(listPos, listPos + list.nodeSize, after ? [after] : []);
  transaction.insert(insertPos, list.type.create(list.attrs, item));
  transaction.setSelection(TextSelection.create(transaction.doc, insertPos + 1 + offset));
  joinMatchingLists(transaction, insertPos);
  const endOfPrevious = transaction.mapping.map(listPos, -1);
  joinMatchingLists(transaction, endOfPrevious);
  editor.view.dispatch(closeHistory(transaction.scrollIntoView()));
  return true;
}

const markers = [
  { find: bulletListInputRegex, target: 'bulletList' },
  { find: orderedListInputRegex, target: 'orderedList' },
  { find: /^\s*\[([ x]?)\]\s$/i, target: 'taskList' },
];

export const VisualListItems = Extension.create({
  name: 'visualListItems',
  priority: 1100,
  addKeyboardShortcuts() {
    return {
      'Mod-Shift-7': () => this.editor.commands.formatListItem('orderedList', true),
      'Mod-Shift-8': () => this.editor.commands.formatListItem('bulletList', true),
      'Mod-Shift-9': () => this.editor.commands.formatListItem('taskList', true),
    };
  },
  addInputRules() {
    return markers.map(({ find, target }) => new InputRule({
      find,
      handler: ({ state, range, match }) => {
        const transaction = state.tr;
        if (!currentItem(transaction) || transaction.selection.$from.parent.type.name !== 'paragraph') return null;
        transaction.delete(range.from, range.to);
        convertItem(transaction, target, target === 'orderedList' ? { start: Number(match[1]) } : null,
          target === 'taskList' ? match[1].toLowerCase() === 'x' : undefined);
      },
    }));
  },
  addCommands() {
    return {
      formatListItem: (target, toggle = false) => ({ tr, commands, dispatch }) => {
        const current = currentItem(tr);
        const itemType = target === 'taskList' ? 'taskItem' : 'listItem';
        if (current) {
          if (toggle && current.list.type.name === target) return commands.liftListItem(itemType);
          if (dispatch) convertItem(tr, target);
          return true;
        }
        const multi = selectedSiblingItems(tr);
        if (!multi) return commands.toggleList(target, itemType);
        if (toggle && multi.allSameType(target)) return commands.liftListItem(itemType);
        if (!toggle && multi.allSameType(target)) return true;
        if (dispatch) convertSiblingItems(tr, multi, target);
        return true;
      },
    };
  },
});
