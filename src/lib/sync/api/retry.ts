import { create, createFileRegistry, fromJson, type Message } from '@bufbuild/protobuf';
import type { GenMessage } from '@bufbuild/protobuf/codegenv2';
import {
  type Duration,
  file_google_protobuf_duration,
  FileDescriptorProtoSchema,
  FileDescriptorSetSchema
} from '@bufbuild/protobuf/wkt';

// google.rpc.RetryInfo and QuotaFailure are not in the well-known types, so their descriptors are built here.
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
            name: 'QuotaFailure',
            field: [
              {
                name: 'violations',
                number: 1,
                label: 'LABEL_REPEATED',
                type: 'TYPE_MESSAGE',
                typeName: '.google.rpc.QuotaFailure.Violation',
                jsonName: 'violations'
              }
            ],
            nestedType: [
              {
                name: 'Violation',
                field: [
                  { name: 'subject', number: 1, label: 'LABEL_OPTIONAL', type: 'TYPE_STRING', jsonName: 'subject' },
                  {
                    name: 'description',
                    number: 2,
                    label: 'LABEL_OPTIONAL',
                    type: 'TYPE_STRING',
                    jsonName: 'description'
                  }
                ]
              }
            ]
          },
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
          },
          {
            name: 'QuotaFailure',
            field: [
              {
                name: 'violations',
                number: 1,
                label: 'LABEL_REPEATED',
                type: 'TYPE_MESSAGE',
                typeName: '.google.rpc.QuotaFailure.Violation',
                jsonName: 'violations'
              }
            ],
            nestedType: [
              {
                name: 'Violation',
                field: [
                  { name: 'subject', number: 1, label: 'LABEL_OPTIONAL', type: 'TYPE_STRING', jsonName: 'subject' },
                  {
                    name: 'description',
                    number: 2,
                    label: 'LABEL_OPTIONAL',
                    type: 'TYPE_STRING',
                    jsonName: 'description'
                  }
                ]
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

type QuotaFailure = Message<'google.rpc.QuotaFailure'> & { violations: { subject: string; description: string }[] };

export const QuotaFailureSchema = registry.getMessage('google.rpc.QuotaFailure') as GenMessage<QuotaFailure>;

/** The wait in ms that a RetryInfo detail asks for, or null without one. */
export function retryDelayMs(details: { retryDelay?: Duration }[]): number | null {
  const d = details[0]?.retryDelay;
  return d ? Number(d.seconds) * 1000 + d.nanos / 1e6 : null;
}
