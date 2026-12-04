#!/usr/bin/env python3
"""Convert the en-uk StarDict archive into a compact subtitle lookup index."""
import argparse
import gzip
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import struct
import unicodedata
from zipfile import ZipFile


class Translations(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.in_bold = False
        self.current = []
        self.values = []

    def handle_starttag(self, tag, attrs):
        if tag == 'b':
            self.in_bold = True
            self.current = []

    def handle_data(self, data):
        if self.in_bold:
            self.current.append(data)

    def handle_endtag(self, tag):
        if tag != 'b' or not self.in_bold:
            return
        self.in_bold = False
        for value in re.split(r'[,;]', ''.join(self.current)):
            value = unicodedata.normalize('NFC', value.replace('\u0301', '').strip())
            if re.fullmatch(r"[А-ЩЬЮЯҐЄІЇа-щьюяґєії'’ -]{1,80}", value) and value not in self.values:
                self.values.append(value)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    with ZipFile(args.archive) as source:
        index = source.read('en-uk/en-uk.idx')
        entries_data = gzip.decompress(source.read('en-uk/en-uk.dict.dz'))
        synonyms = source.read('en-uk/en-uk.syn')
    records = []
    words = {}
    cursor = 0
    while cursor < len(index):
        end = index.index(b'\0', cursor)
        word = index[cursor:end].decode('utf-8')
        offset, length = struct.unpack_from('>II', index, end + 1)
        cursor = end + 9
        parsed = Translations()
        parsed.feed(entries_data[offset:offset + length].decode('utf-8'))
        records.append(word)
        if parsed.values and re.fullmatch(r"[A-Za-z]+(?:['’‑-][A-Za-z]+)*", word):
            words[word] = parsed.values
    forms = {}
    cursor = 0
    while cursor < len(synonyms):
        end = synonyms.index(b'\0', cursor)
        form = synonyms[cursor:end].decode('utf-8')
        reference, = struct.unpack_from('>I', synonyms, end + 1)
        cursor = end + 5
        word = records[reference]
        if word in words and re.fullmatch(r"[A-Za-z]+(?:['’‑-][A-Za-z]+)*", form):
            choices = forms.setdefault(form, [])
            if word not in choices:
                choices.append(word)
    args.output.write_text(json.dumps({'words': words, 'forms': forms}, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print(f'{len(words)} headwords and {len(forms)} inflected forms')


if __name__ == '__main__':
    main()
