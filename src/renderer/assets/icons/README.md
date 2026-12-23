# Icon font

`MaterialSymbolsOutlined.woff2` is Google's Material Symbols Outlined (Apache License 2.0,
https://github.com/google/material-design-icons), bundled so Cue's icons never depend on
the network. It has every icon, with the axes reduced to `FILL` (0 to 1): weight 400,
grade 0 and optical size 20 are fixed. That takes it from 4 MB to under 0.5 MB.

To refresh it, download the variable woff2 that Google Fonts serves, then with fontTools:

```python
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
f = instancer.instantiateVariableFont(TTFont('full.woff2'), {'opsz': 20, 'wght': 400, 'GRAD': 0})
f.flavor = 'woff2'
f.save('MaterialSymbolsOutlined.woff2')
```
