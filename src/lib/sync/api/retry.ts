import { create, createFileRegistry, fromJson, type Message } from '@bufbuild/protobuf';
import type { GenMessage } from '@bufbuild/protobuf/codegenv2';
import {
  type Duration,
  file_google_protobuf_duration,
  FileDescriptorProtoSchema,
  FileDescriptorSetSchema
} from '@bufbuild/protobuf/wkt';

// google.rpc.RetryInfo is not in the well-known types, so its descriptor is built here.
const registry = createFileRegistry(
  create(FileDescriptorSetSchema, {
    file: [
      file_google_protobuf_duration.proto,
      fromJson(FileDescriptorProtoSchema, {
        name: 'google/rpc/error_details.proto',
        package: 'google.rpc',
        dependency: ['google/protobuf/duration.proto'],
        syntax: 'proto3',
        messageType: [
          {
            name: 'RetryInfo',
            field: [
              {
                name: 'retry_delay',
                number: 1,
                label: 'LABEL_OPTIONAL',
                type: 'TYPE_MESSAGE',
                typeName: '.google.protobuf.Duration',
                jsonName: 'retryDelay'
              }
            ]
          }
        ]
      })
    ]
  })
);

type RetryInfo = Message<'google.rpc.RetryInfo'> & { retryDelay?: Duration };

export const RetryInfoSchema = registry.getMessage('google.rpc.RetryInfo') as GenMessage<RetryInfo>;

/** The wait in ms that a RetryInfo detail asks for, or null without one. */
export function retryDelayMs(details: { retryDelay?: Duration }[]): number | null {
  const d = details[0]?.retryDelay;
  return d ? Number(d.seconds) * 1000 + d.nanos / 1e6 : null;
}
