# Nodegroid node reference (v1)

Generated from the editor's own node library, so these are the exact `type` strings and pin indices. Save-file version: 2.

## Prompt preamble

Copy this together with the reference when asking an AI to build a graph:

```text
Generate one Nodegroid graph JSON file I can import with File ▸ Open Graph. Use only the node `type` strings, pin names, and pin indices in the attached reference. Return raw JSON only — no markdown fences, no commentary. Respect the connection rules and dynamic pin counts.
```

## File format

Top level:

```json
{
  "version": 2,
  "activeGraphId": "main",
  "nextNodeId": 20,
  "nextVariableId": 2,
  "nextFunctionId": 1,
  "variables": [
    {
      "id": 1,
      "name": "values",
      "type": "any",
      "defaultValue": null
    }
  ],
  "functions": [],
  "mainGraph": {
    "nodes": [],
    "connections": []
  }
}
```

Node object keys:

- `id` — unique integer within its graph
- `type` — one of the nodeTypes[].type strings
- `x` — integer canvas position
- `y` — integer canvas position
- `fields` — literal values and dynamic settings, keyed by field name
- `inputDefaults` — values for unconnected data pins, keyed by pin name
- `varId` — variable id (variable nodes only)
- `funcId` — function id (function nodes only)
- `locked` — optional boolean; blocks editing

Connection object keys:

- `fromNodeId` — source node id
- `fromPin` — zero-based index into source.out
- `toNodeId` — target node id
- `toPin` — zero-based index into target.in

Rules:

1. Exactly one `entry` node drives each graph's exec chain.
2. Every exec chain must start at an exec output and end where no further exec pin is wired.
3. Data flows backwards from a target input pin to the source output pin; cycles in data pins are not allowed.
4. Do not wire output pins to output pins or input pins to input pins.
5. `return_` (note the trailing underscore) ends a user function; `entry` starts the main graph.

Pin types: `exec`, `number`, `string`, `boolean`, `array`, `object`, `series`, `any`

## Node types

### Flow

#### `entry` — Entry

Inputs:

_none_

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

#### `return_` — Return

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | value | `any` | `null` |

Outputs:

_none_

#### `branch` — Branch (if)

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | condition | `boolean` | `false` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | true | `exec` |  |
| 1 | false | `exec` |  |

#### `forloop` — For Loop

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | first | `number` | `0` |
| 2 | last | `number` | `10` |
| 3 | break | `exec` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | body | `exec` |  |
| 1 | index | `number` |  |
| 2 | completed | `exec` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `inclusive` | boolean | `false` |  |

#### `whileloop` — While Loop

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | condition | `boolean` | `true` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | body | `exec` |  |
| 1 | completed | `exec` |  |

#### `reroute` — Reroute

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `any` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `any` |  |

Notes:

- Optional pass-through. Its pin type is taken from the wire; avoid unless the graph really needs a joint.

#### `sequence` — Sequence

Dynamic: `fields.count` (min 2, max 10, default 2). Outputs one exec pin per count, named "0".."count-1"; there are no data outputs.

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | 0 | `exec` |  |
| 1 | 1 | `exec` |  |

#### `foreach` — For Each

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | array | `array` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | body | `exec` |  |
| 1 | item | `any` |  |
| 2 | index | `number` |  |
| 3 | completed | `exec` |  |

#### `gate` — Gate (bool)

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | open | `boolean` | `true` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

#### `gate_flow` — Gate

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | enter | `exec` |  |
| 1 | open | `exec` |  |
| 2 | close | `exec` |  |
| 3 | toggle | `exec` |  |
| 4 | start closed | `boolean` | `false` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | exit | `exec` |  |

#### `do_once` — Do Once

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | reset | `exec` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

#### `do_n` — Do N

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | enter | `exec` |  |
| 1 | n | `number` | `1` |
| 2 | reset | `exec` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | exit | `exec` |  |

#### `flip_flop` — Flip Flop

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | A | `exec` |  |
| 1 | B | `exec` |  |
| 2 | is A | `boolean` |  |

#### `multi_gate` — MultiGate

Dynamic: `fields.count` (min 2, max 16, default 2). Outputs one exec pin per count, named "out 0"..; each activation fires the next unused one.

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | reset | `exec` |  |
| 2 | random | `boolean` | `false` |
| 3 | loop | `boolean` | `false` |
| 4 | start | `number` | `-1` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | out 0 | `exec` |  |
| 1 | out 1 | `exec` |  |

#### `switch` — Switch on Int

Dynamic: `fields.count` (min 1, max 32, default 3). Outputs count case exec pins numbered from fields.startIndex, then a "default" exec pin unless fields.hasDefault is false.

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | value | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | 0 | `exec` |  |
| 1 | 1 | `exec` |  |
| 2 | 2 | `exec` |  |
| 3 | default | `exec` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `startIndex` | number | `0` |  |
| `hasDefault` | boolean | `true` |  |

#### `switch_string` — Switch on String

Dynamic: `fields.cases` (min 1, max 32, default ["case 1","case 2"]). Outputs one exec pin per string in fields.cases (exact, case-sensitive match), then a "default" exec pin unless fields.hasDefault is false.

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | value | `string` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | case 1 | `exec` |  |
| 1 | case 2 | `exec` |  |
| 2 | default | `exec` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `hasDefault` | boolean | `true` |  |

### Layout

#### `comment` — Comment

Inputs:

_none_

Outputs:

_none_

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `text` | string | `"Comment"` |  |
| `icon` | select | `"none"` | `none`, `📌`, `⚙`, `✔`, `⚠`, `★`, `⚡`, `▶`, `●`, `◆`, `🔧`, `📄`, `🔍` |
| `fontSize` | number | `12` |  |
| `color` | color | `"#00dc82"` |  |
| `bgColor` | color | `"#00dc82"` |  |
| `bgStyle` | select | `"translucent"` | `translucent`, `solid`, `none` |
| `borderColor` | color | `"#00dc82"` |  |
| `borderStyle` | select | `"dashed"` | `dashed`, `solid`, `dotted`, `none` |
| `borderWidth` | number | `1.5` |  |

Notes:

- Layout-only node; it does not execute. `fields.w` and `fields.h` store its size.

### Output

#### `print` — Print

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | value | `any` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

#### `log_warn` — Log Warning

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | value | `any` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

#### `log_error` — Log Error

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | value | `any` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

#### `clear_output` — Clear Output

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

#### `plot_graph` — Plot Graph

Dynamic: `fields.seriesCount` (min 1, max 16, default 3). Inputs are exec (index 0), x (index 1), then series1..seriesCount. Wire a Plot Series output to the matching series input index (series1 starts at index 2).

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | x | `number` | `0` |
| 2 | series1 | `series` |  |
| 3 | series2 | `series` |  |
| 4 | series3 | `series` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `chart` | string | `""` |  |
| `preset` | select | `""` | ``, `line`, `smooth`, `step`, `area`, `area-stacked`, `scatter`, `bubble`, `monitor`, `bar`, `bar-stacked`, `bar-horizontal`, `combo`, `histogram`, `box`, `heatmap`, `candlestick`, `pie`, `donut`, `radar`, `polar`, `minimal`, `presentation`, `print`, `neon` |
| `title` | string | `""` |  |
| `xLabel` | string | `"X"` |  |
| `yLabel` | string | `"Y"` |  |
| `y2Label` | string | `""` |  |
| `legendPos` | select | `"top-right"` | `top-right`, `top-left`, `bottom-right`, `bottom-left` |
| `showLegend` | boolean | `true` |  |
| `tickFormat` | select | `"auto"` | `auto`, `fixed`, `scientific` |
| `logX` | boolean | `false` |  |
| `logY` | boolean | `false` |  |
| `refLines` | string | `""` |  |

#### `plot_series` — Plot Series

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | y | `number` | `0` |
| 1 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | series | `series` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `label` | string | `"Series"` |  |
| `color` | color | `"#00dc82"` |  |
| `style` | select | `"line"` | `line`, `step`, `scatter`, `bar`, `area` |
| `lineWidth` | number | `1.5` |  |
| `dash` | select | `"solid"` | `solid`, `dash`, `dot` |
| `marker` | select | `"circle"` | `none`, `circle`, `square`, `triangle` |
| `opacity` | number | `0.8` |  |
| `axis` | select | `"left"` | `left`, `right` |
| `stack` | boolean | `false` |  |

#### `plot_data` — Plot Data

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | data | `any` | `[]` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | series | `series` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `chart` | string | `""` |  |
| `preset` | select | `""` | ``, `line`, `smooth`, `step`, `area`, `area-stacked`, `scatter`, `bubble`, `monitor`, `bar`, `bar-stacked`, `bar-horizontal`, `combo`, `histogram`, `box`, `heatmap`, `candlestick`, `pie`, `donut`, `radar`, `polar`, `minimal`, `presentation`, `print`, `neon` |
| `label` | string | `"Data"` |  |
| `color` | color | `"#00dc82"` |  |
| `style` | select | `"line"` | `line`, `step`, `scatter`, `bar`, `area` |
| `lineWidth` | number | `1.5` |  |
| `dash` | select | `"solid"` | `solid`, `dash`, `dot` |
| `opacity` | number | `0.8` |  |

### Input

#### `time` — Time

Inputs:

_none_

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | seconds | `number` |  |

#### `mouse_position` — Mouse Position

Inputs:

_none_

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` |  |
| 1 | y | `number` |  |

#### `http_fetch` — HTTP Fetch

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | url | `string` | `""` |
| 2 | method | `string` | `"GET"` |
| 3 | body | `any` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | data | `any` |  |
| 2 | status | `number` |  |
| 3 | ok | `boolean` |  |
| 4 | error | `string` |  |

#### `data_stream` — Data Stream

Inputs:

_none_

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `number` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `source` | select | `"sine"` | `sine`, `random walk`, `noise`, `counter`, `constant` |
| `frequency` | number | `0.1` |  |
| `amplitude` | number | `1` |  |
| `constant` | number | `0` |  |

### Constants

#### `number_literal` — Number

Inputs:

_none_

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `value` | number | `0` |  |

#### `string_literal` — String

Inputs:

_none_

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `string` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `value` | string | `""` |  |

#### `bool_literal` — Boolean

Inputs:

_none_

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `boolean` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `value` | boolean | `false` |  |

### Math

#### `add` — Add

Dynamic: `fields.count` (min 2, max 26, default 2). Inputs are named a, b, c… (fields.count of them) and are combined left to right.

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `subtract` — Subtract

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `multiply` — Multiply

Dynamic: `fields.count` (min 2, max 26, default 2). Inputs are named a, b, c… (fields.count of them) and are combined left to right.

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `divide` — Divide

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `modulo` — Modulo

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `power` — Power

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `sin` — Sin

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `cos` — Cos

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `tan` — Tan

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `asin` — ASin

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `acos` — ACos

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `atan` — ATan

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `random` — Random

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | min | `number` | `0` |
| 1 | max | `number` | `1` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `seed` | number | `0` |  |

#### `negate` — Negate

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `sqrt` — Sqrt

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `abs` — Abs

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `floor` — Floor

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `ceil` — Ceil

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `round` — Round

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `sign` — Sign

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `exp` — Exp

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `ln` — Ln

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `log10` — Log10

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `deg2rad` — DegToRad

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `rad2deg` — RadToDeg

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `min` — Min

Dynamic: `fields.count` (min 2, max 26, default 2). Inputs are named a, b, c… (fields.count of them) and are combined left to right.

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `max` — Max

Dynamic: `fields.count` (min 2, max 26, default 2). Inputs are named a, b, c… (fields.count of them) and are combined left to right.

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `atan2` — Atan2

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | y | `number` | `0` |
| 1 | x | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `clamp` — Clamp

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `number` | `0` |
| 1 | min | `number` | `0` |
| 2 | max | `number` | `1` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `lerp` — Lerp

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `1` |
| 2 | t | `number` | `0.5` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `map_range` — Map Range

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `number` | `0` |
| 1 | inMin | `number` | `0` |
| 2 | inMax | `number` | `1` |
| 3 | outMin | `number` | `0` |
| 4 | outMax | `number` | `100` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `random_int` — Random Int

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | min | `number` | `0` |
| 1 | max | `number` | `10` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `seed` | number | `0` |  |

#### `pi` — Pi

Inputs:

_none_

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `e_const` — E

Inputs:

_none_

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

### Logic

#### `equals` — Equal

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `boolean` |  |

#### `not_equals` — Not Equal

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `boolean` |  |

#### `greater` — Greater

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `boolean` |  |

#### `less` — Less

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `boolean` |  |

#### `greater_eq` — Greater or Equal

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `boolean` |  |

#### `less_eq` — Less or Equal

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `number` | `0` |
| 1 | b | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `boolean` |  |

#### `and` — AND

Dynamic: `fields.count` (min 2, max 26, default 2). Inputs are named a, b, c… (fields.count of them) and are combined left to right.

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `boolean` | `false` |
| 1 | b | `boolean` | `false` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `boolean` |  |

#### `or` — OR

Dynamic: `fields.count` (min 2, max 26, default 2). Inputs are named a, b, c… (fields.count of them) and are combined left to right.

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `boolean` | `false` |
| 1 | b | `boolean` | `false` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `boolean` |  |

#### `not` — NOT

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | x | `boolean` | `false` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `boolean` |  |

#### `xor` — XOR

Dynamic: `fields.count` (min 2, max 26, default 2). Inputs are named a, b, c… (fields.count of them) and are combined left to right.

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `boolean` | `false` |
| 1 | b | `boolean` | `false` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `boolean` |  |

#### `select` — Select

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | condition | `boolean` | `true` |
| 1 | ifTrue | `any` | `0` |
| 2 | ifFalse | `any` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `any` |  |

### String

#### `concat` — Concat

Dynamic: `fields.count` (min 2, max 26, default 2). Inputs are named a, b, c… (fields.count of them) and are combined left to right.

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `any` | `""` |
| 1 | b | `any` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `string` |  |

#### `to_string` — To String

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `any` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `string` |  |

#### `string_length` — String Length

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `string` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `to_upper` — To Upper

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `string` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `string` |  |

#### `to_lower` — To Lower

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `string` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `string` |  |

#### `substring` — Substring

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `string` | `""` |
| 1 | start | `number` | `0` |
| 2 | end | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `string` |  |

#### `split` — Split

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `string` | `""` |
| 1 | separator | `string` | `","` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `array` |  |

#### `string_replace` — Replace

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `string` | `""` |
| 1 | search | `string` | `""` |
| 2 | replacement | `string` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `string` |  |

#### `trim` — Trim

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `string` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `string` |  |

#### `index_of_str` — Index Of

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `string` | `""` |
| 1 | search | `string` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `char_at` — Char At

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `string` | `""` |
| 1 | index | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `string` |  |

### Convert

#### `to_number` — To Number

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `any` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `to_boolean` — To Boolean

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `any` | `false` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `boolean` |  |

### Data

#### `array_create` — Make Array

Dynamic: `fields.count` (min 0, max 32, default 0). Inputs are named "0".."count-1" and become the array elements in order; count 0 makes an empty array.

Inputs:

_none_

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |

#### `array_push` — Array Push

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | array | `array` |  |
| 2 | item | `any` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

#### `array_get` — Array Get

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |
| 1 | index | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | item | `any` |  |

#### `array_length` — Array Length

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | length | `number` |  |

#### `array_set` — Array Set

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | array | `array` |  |
| 2 | index | `number` | `0` |
| 3 | value | `any` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

#### `array_pop` — Array Pop

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | array | `array` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

#### `array_slice` — Array Slice

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |
| 1 | start | `number` | `0` |
| 2 | end | `number` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |

#### `array_join` — Array Join

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |
| 1 | separator | `string` | `","` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `string` |  |

#### `array_contains` — Array Contains

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |
| 1 | item | `any` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `boolean` |  |

#### `array_index_of` — Array Index Of

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |
| 1 | item | `any` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `array_sum` — Array Sum

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `array_min` — Array Min

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `array_max` — Array Max

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `number` |  |

#### `array_reverse` — Array Reverse

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |

#### `array_sort` — Array Sort

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |

#### `array_concat` — Array Concat

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | a | `array` |  |
| 1 | b | `array` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | array | `array` |  |

#### `object_create` — Create Object

Inputs:

_none_

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | object | `object` |  |

#### `object_set` — Object Set

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | object | `object` |  |
| 2 | key | `string` | `"key"` |
| 3 | value | `any` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

#### `object_get` — Object Get

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | object | `object` |  |
| 1 | key | `string` | `"key"` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `any` |  |

#### `object_keys` — Object Keys

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | object | `object` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | keys | `array` |  |

#### `object_values` — Object Values

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | object | `object` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | values | `array` |  |

#### `object_has` — Object Has

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | object | `object` |  |
| 1 | key | `string` | `"key"` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `boolean` |  |

### Files

#### `open_file` — Open File

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | text | `string` |  |
| 2 | fileName | `string` |  |
| 3 | size | `number` |  |
| 4 | ok | `boolean` |  |
| 5 | error | `string` |  |

#### `read_text_file` — Read Text File

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | fileName | `string` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | text | `string` |  |
| 2 | lines | `array` |  |
| 3 | ok | `boolean` |  |
| 4 | error | `string` |  |

#### `load_file` — Load File

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | data | `any` |  |
| 2 | text | `string` |  |
| 3 | success | `boolean` |  |
| 4 | error | `string` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `format` | select | `"auto"` | `auto`, `json`, `csv`, `text` |
| `hasHeader` | boolean | `true` |  |

#### `parse_json` — Parse JSON

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | jsonText | `string` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | data | `any` |  |
| 1 | ok | `boolean` |  |
| 2 | isArray | `boolean` |  |
| 3 | error | `string` |  |

#### `parse_csv` — Parse CSV

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | csvText | `string` | `""` |
| 1 | delimiter | `string` | `","` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | rows | `array` |  |
| 1 | headers | `array` |  |
| 2 | rowCount | `number` |  |
| 3 | ok | `boolean` |  |
| 4 | error | `string` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `hasHeader` | boolean | `true` |  |
| `autoNumber` | boolean | `true` |  |
| `emptyCell` | select | `"text"` | `text`, `null`, `zero` |

#### `write_text_file` — Write Text File

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | text | `string` | `""` |
| 2 | fileName | `string` | `"output.txt"` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | ok | `boolean` |  |
| 2 | error | `string` |  |

#### `export_json` — Export JSON

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | data | `any` | `null` |
| 2 | fileName | `string` | `"data.json"` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | jsonText | `string` |  |
| 2 | ok | `boolean` |  |
| 3 | error | `string` |  |

Fields:

| Key | Kind | Default | Options |
| --- | --- | --- | --- |
| `prettyPrint` | boolean | `true` |  |

#### `export_csv` — Export CSV

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | rows | `array` |  |
| 2 | fileName | `string` | `"data.csv"` |
| 3 | delimiter | `string` | `","` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | csvText | `string` |  |
| 2 | ok | `boolean` |  |
| 3 | error | `string` |  |

#### `download_file` — Download File

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | content | `any` |  |
| 2 | filename | `string` | `"download.txt"` |
| 3 | mime | `string` | `"text/plain"` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

#### `file_info` — File Info

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | fileName | `string` | `""` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | baseName | `string` |  |
| 1 | extension | `string` |  |
| 2 | mimeType | `string` |  |

#### `format_path` — Format Path

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | folder | `string` | `""` |
| 1 | name | `string` | `"file"` |
| 2 | extension | `string` | `".txt"` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | path | `string` |  |

### Variables

#### `get_variable` — Get Variable

Requires: `varId`

Inputs:

_none_

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (unnamed) | `any` |  |

Notes:

- varId must match an id in the top-level variables array.
- The value pin adopts the variable's declared type (number, string, boolean, any) and container (single, array, set, map).
- A container other than single adds `container` to the pin and changes its shape/color; array and set pins convert implicitly.
- An `any` variable accepts every type, so use it when a data pin is typed array, object or series.
- Output index 0 is the variable value.

#### `get_variable_validated` — Validated Get

Requires: `varId`

Inputs:

_none_

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | value | `any` |  |
| 1 | is valid | `boolean` |  |

Notes:

- varId must match an id in the top-level variables array.
- The value pin adopts the variable's declared type (number, string, boolean, any) and container (single, array, set, map).
- A container other than single adds `container` to the pin and changes its shape/color; array and set pins convert implicitly.
- An `any` variable accepts every type, so use it when a data pin is typed array, object or series.
- Output index 0 is the variable value; output index 1 is `is valid` (boolean).

#### `set_variable` — Set Variable

Requires: `varId`

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |
| 1 | value | `any` | `0` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | (exec) | `exec` |  |

Notes:

- varId must match an id in the top-level variables array.
- The value pin adopts the variable's declared type (number, string, boolean, any) and container (single, array, set, map).
- A container other than single adds `container` to the pin and changes its shape/color; array and set pins convert implicitly.
- An `any` variable accepts every type, so use it when a data pin is typed array, object or series.
- Input index 0 is the exec pin; input index 1 is the value. Reference the variable by id in `varId`; the node title comes from the variable name.

### Validation

#### `is_valid` — Is Valid

Inputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | object | `any` | `null` |

Outputs:

| Index | Name | Type | Default |
| --- | --- | --- | --- |
| 0 | is valid | `boolean` |  |

### Functions

#### `function_call` — Function

Requires: `funcId`

Inputs:

_none_

Outputs:

_none_

Notes:

- funcId must match a function id in the top-level functions array.
- Pins are generated from that function's inputPins/outputPins, so build functions before referencing them.

#### `function_input` — Input

Requires: `funcId`

Inputs:

_none_

Outputs:

_none_

Notes:

- funcId must match a function id in the top-level functions array.
- Pins are generated from that function's inputPins/outputPins, so build functions before referencing them.

#### `function_output` — Output

Requires: `funcId`

Inputs:

_none_

Outputs:

_none_

Notes:

- funcId must match a function id in the top-level functions array.
- Pins are generated from that function's inputPins/outputPins, so build functions before referencing them.

## Requested-node recipes

Array average (there is no average node): `array_sum` out 0 → `divide` in 0; `array_length` out 0 → `divide` in 1.

Array slice: `array` → in 0, `start` → in 1, `end` → in 2. Leave them unwired and set `inputDefaults: { start: 0, end: 0 }`.

Plot a value over time: `plot_series` in 0 ← the value; `plot_series` out 0 → `plot_graph` in 2 (series1); `time` out 0 → `plot_graph` in 1 (x); exec → `plot_graph` in 0.
Charts: set `fields.preset` (bar, pie, heatmap, …) and `fields.chart` (tab name) on `plot_graph` or `plot_data`. `plot_data.data` accepts numbers, [x,y], [x,y,size], {category: value}, {category: [values]} and {x,open,high,low,close}.

## Example nodes

These objects can be pasted into `mainGraph.nodes`. Ids are local to this example.

```json
[
  {
    "id": 1,
    "type": "entry",
    "x": 80,
    "y": 100
  },
  {
    "id": 2,
    "type": "time",
    "x": 80,
    "y": 200
  },
  {
    "id": 3,
    "type": "mouse_position",
    "x": 80,
    "y": 280
  },
  {
    "id": 4,
    "type": "whileloop",
    "x": 420,
    "y": 100,
    "inputDefaults": {
      "condition": true
    }
  },
  {
    "id": 5,
    "type": "sequence",
    "x": 640,
    "y": 100,
    "fields": {
      "count": 8
    }
  },
  {
    "id": 6,
    "type": "do_once",
    "x": 860,
    "y": 100
  },
  {
    "id": 7,
    "type": "branch",
    "x": 1060,
    "y": 100,
    "inputDefaults": {
      "condition": false
    }
  },
  {
    "id": 8,
    "type": "array_push",
    "x": 1060,
    "y": 260
  },
  {
    "id": 9,
    "type": "array_slice",
    "x": 1260,
    "y": 380,
    "inputDefaults": {
      "start": 0,
      "end": 0
    }
  },
  {
    "id": 10,
    "type": "array_length",
    "x": 1460,
    "y": 380
  },
  {
    "id": 11,
    "type": "array_sum",
    "x": 1460,
    "y": 460
  },
  {
    "id": 12,
    "type": "plot_series",
    "x": 1660,
    "y": 300,
    "fields": {
      "label": "Series",
      "color": "#00dc82",
      "style": "line"
    },
    "inputDefaults": {
      "y": 0
    }
  },
  {
    "id": 13,
    "type": "plot_graph",
    "x": 1860,
    "y": 200,
    "fields": {
      "seriesCount": 3
    },
    "inputDefaults": {
      "x": 0
    }
  },
  {
    "id": 14,
    "type": "set_variable",
    "x": 1260,
    "y": 100,
    "inputDefaults": {
      "value": 0
    },
    "varId": 1
  },
  {
    "id": 15,
    "type": "get_variable",
    "x": 860,
    "y": 380,
    "varId": 1
  },
  {
    "id": 16,
    "type": "divide",
    "x": 1660,
    "y": 460,
    "inputDefaults": {
      "a": 0,
      "b": 0
    }
  },
  {
    "id": 17,
    "type": "number_literal",
    "x": 1660,
    "y": 540,
    "fields": {
      "value": 2
    }
  }
]
```

Example connections (matching node ids above):

```json
[
  {
    "fromNodeId": 1,
    "fromPin": 0,
    "toNodeId": 4,
    "toPin": 0
  },
  {
    "fromNodeId": 4,
    "fromPin": 0,
    "toNodeId": 5,
    "toPin": 0
  },
  {
    "fromNodeId": 5,
    "fromPin": 0,
    "toNodeId": 6,
    "toPin": 0
  },
  {
    "fromNodeId": 6,
    "fromPin": 0,
    "toNodeId": 7,
    "toPin": 0
  },
  {
    "fromNodeId": 5,
    "fromPin": 1,
    "toNodeId": 14,
    "toPin": 0
  },
  {
    "fromNodeId": 2,
    "fromPin": 0,
    "toNodeId": 14,
    "toPin": 1
  },
  {
    "fromNodeId": 15,
    "fromPin": 0,
    "toNodeId": 8,
    "toPin": 1
  },
  {
    "fromNodeId": 2,
    "fromPin": 0,
    "toNodeId": 8,
    "toPin": 2
  },
  {
    "fromNodeId": 15,
    "fromPin": 0,
    "toNodeId": 9,
    "toPin": 0
  },
  {
    "fromNodeId": 2,
    "fromPin": 0,
    "toNodeId": 9,
    "toPin": 1
  },
  {
    "fromNodeId": 3,
    "fromPin": 0,
    "toNodeId": 9,
    "toPin": 2
  },
  {
    "fromNodeId": 9,
    "fromPin": 0,
    "toNodeId": 10,
    "toPin": 0
  },
  {
    "fromNodeId": 15,
    "fromPin": 0,
    "toNodeId": 11,
    "toPin": 0
  },
  {
    "fromNodeId": 11,
    "fromPin": 0,
    "toNodeId": 16,
    "toPin": 0
  },
  {
    "fromNodeId": 10,
    "fromPin": 0,
    "toNodeId": 16,
    "toPin": 1
  },
  {
    "fromNodeId": 16,
    "fromPin": 0,
    "toNodeId": 12,
    "toPin": 0
  },
  {
    "fromNodeId": 12,
    "fromPin": 0,
    "toNodeId": 13,
    "toPin": 2
  },
  {
    "fromNodeId": 2,
    "fromPin": 0,
    "toNodeId": 13,
    "toPin": 1
  },
  {
    "fromNodeId": 5,
    "fromPin": 2,
    "toNodeId": 13,
    "toPin": 0
  }
]
```

Example variables:

```json
[
  {
    "id": 1,
    "name": "values",
    "type": "any",
    "defaultValue": null
  }
]
```

Wiring notes:

- get_variable out[0] is typed `any` here because variable 1 is `any`; `any` connects to array pins.
- array_slice unwired start/end use inputDefaults.start/inputDefaults.end. Wiring them uses toPin 1 and toPin 2.
- There is no average node: wire array_sum (out 0) → divide.in[0] and array_length (out 0) → divide.in[1].
- plot_series.in[0] is y; plot_series.out[0] is series. Wire it to plot_graph.in[2] for series1.
- sequence.fields.count is 8 here, so its exec outputs are indices 0 through 7.
- do_once runs its output chain once per Play run or function call, until its reset input is entered. do_n, flip_flop, gate_flow and multi_gate keep state the same way.
- A node with several exec inputs acts on the one that was entered: wire forloop's break from inside its body to stop after the current iteration.
- time.out[0] is seconds; mouse_position.out[0] is x and out[1] is y.

## Notes

- There is no `array_average` node type. Use array_sum ÷ array_length, or define a user function.
- Variable types are number, string, boolean, and any; `container` adds array/set/map semantics (e.g. number+array = number[]).
- Variables with scope="graph" are local to that graph/function and cannot be referenced from other graphs.
- Use `is_valid` to test a nullable value; it returns a boolean and never throws on null/undefined.
- Nodes with a `dynamic` entry have field-driven pins, so set those fields before computing pin indices.
- The titles shown in the editor are not type strings; always use the `type` value from nodeTypes.
