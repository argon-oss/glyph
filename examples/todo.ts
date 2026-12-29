/**
 * A small todo list built with glyph — a hands-on demo of the public API.
 *
 * Run it in a real terminal:
 *
 *   npm run demo
 *
 * Keys:
 *   up / down    move the selection
 *   space/enter  toggle the selected item
 *   a            add an item (type, enter saves, esc cancels)
 *   d            delete the selected item
 *   c            clear completed items
 *   q            quit
 */
import {createElement, useState} from 'react'
import type {ReactElement} from 'react'
import {
  Box,
  Text,
  render,
  useApp,
  useInput,
  useTerminalTitle,
  type InputKey,
  type TextProps,
} from '../src/index.ts'

type Todo = {
  readonly id: number
  readonly text: string
  readonly done: boolean
}

const SELECTED: TextProps = {color: 'yellow', bold: true}
const SELECTED_DONE: TextProps = {color: 'yellow', dim: true, strikethrough: true}
const DONE: TextProps = {color: 'green', dim: true, strikethrough: true}
const PLAIN: TextProps = {}

let nextId = 1
function makeTodo(text: string): Todo {
  const todo: Todo = {id: nextId, text, done: false}
  nextId += 1
  return todo
}

function isPrintable(input: string, key: InputKey): boolean {
  if (input.length === 0 || key.ctrl || key.meta) return false
  for (const char of input) {
    const code = char.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f) return false
  }
  return true
}

function TodoApp(): ReactElement {
  const {exit} = useApp()
  useTerminalTitle('glyph todo')
  const [todos, setTodos] = useState<readonly Todo[]>([
    makeTodo('Try the todo demo'),
    makeTodo('Press a to add an item'),
    makeTodo('Press space to toggle it'),
  ])
  const [selected, setSelected] = useState(0)
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState('')

  const current = Math.min(selected, Math.max(0, todos.length - 1))
  const doneCount = todos.filter((todo) => todo.done).length

  function toggle(index: number): void {
    setTodos((list) => list.map((todo, i) => (i === index ? {...todo, done: !todo.done} : todo)))
  }

  function remove(index: number): void {
    setTodos((list) => list.filter((_, i) => i !== index))
    setSelected(Math.max(0, Math.min(index, todos.length - 2)))
  }

  function commitDraft(): void {
    const text = draft.trim()
    if (text.length > 0) {
      setTodos((list) => [...list, makeTodo(text)])
      setSelected(todos.length)
    }
    setDraft('')
    setAdding(false)
  }

  useInput((input, key) => {
    if (adding) {
      if (key.return) commitDraft()
      else if (key.escape) {
        setDraft('')
        setAdding(false)
      } else if (key.backspace) {
        setDraft((value) => value.slice(0, -1))
      } else if (isPrintable(input, key)) {
        setDraft((value) => value + input)
      }
      return
    }
    if (key.upArrow) setSelected(Math.max(0, current - 1))
    else if (key.downArrow) setSelected(Math.min(todos.length - 1, current + 1))
    else if (key.return || input === ' ') {
      if (todos.length > 0) toggle(current)
    } else if (input === 'a') setAdding(true)
    else if ((input === 'd' || input === 'x' || key.delete) && todos.length > 0) remove(current)
    else if (input === 'c') {
      setTodos((list) => list.filter((todo) => !todo.done))
      setSelected(0)
    } else if (input === 'q') exit()
  })

  return createElement(
    Box,
    {
      flexDirection: 'column',
      borderStyle: 'round',
      borderColor: 'cyan',
      paddingX: 1,
      gap: 1,
    },
    createElement(
      Box,
      {flexDirection: 'row', justifyContent: 'space-between'},
      createElement(Text, {bold: true, color: 'cyan'}, 'glyph todo'),
      createElement(Text, {dim: true}, `${todos.length - doneCount} open · ${doneCount} done`),
    ),
    todos.length === 0
      ? createElement(Text, {dim: true}, 'Nothing here yet — press a to add an item.')
      : createElement(
          Box,
          {flexDirection: 'column'},
          ...todos.map((todo, index) => {
            const isCurrent = index === current
            const textStyle: TextProps = isCurrent ? (todo.done ? SELECTED_DONE : SELECTED) : todo.done ? DONE : PLAIN
            return createElement(
              Box,
              {key: todo.id, flexDirection: 'row', gap: 1},
              createElement(Text, isCurrent ? {color: 'yellow', bold: true} : PLAIN, isCurrent ? '>' : ' '),
              createElement(Text, todo.done ? {color: 'green'} : PLAIN, todo.done ? '[x]' : '[ ]'),
              createElement(Text, textStyle, todo.text),
            )
          }),
        ),
    adding
      ? createElement(Text, {color: 'cyan'}, `new item: ${draft}▌  (enter saves, esc cancels)`)
      : createElement(Text, {dim: true}, '↑↓ move  space toggle  a add  d delete  c clear done  q quit'),
  )
}

render(createElement(TodoApp))
