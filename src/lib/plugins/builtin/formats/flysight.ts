import { readFlySight } from '#lib/domain/formats/flysight';

import type { ConverterPlugin } from '../../converterKind';
import { readText } from './shared';

export default {
  id: 'updraft/flysight',
  name: 'FlySight',
  kind: 'converter',
  apiVersion: 1,
  label: 'FlySight',
  extensions: ['csv'],
  read: readText(readFlySight)
} satisfies ConverterPlugin;
