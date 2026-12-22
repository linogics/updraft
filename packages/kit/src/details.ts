import { create, createFileRegistry, fromJson, type Message } from '@bufbuild/protobuf';
import type { GenMessage } from '@bufbuild/protobuf/codegenv2';
import {
  type Duration,
  file_google_protobuf_duration,
  FileDescriptorProtoSchema,
  FileDescriptorSetSchema
} from '@bufbuild/protobuf/wkt';

// google.rpc.ErrorInfo, RetryInfo and QuotaFailure are not in the well-known types, so their descriptors are built here.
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
            name: 'ErrorInfo',
            field: [
              { name: 'reason', number: 1, label: 'LABEL_OPTIONAL', type: 'TYPE_STRING', jsonName: 'reason' },
              { name: 'domain', number: 2, label: 'LABEL_OPTIONAL', type: 'TYPE_STRING', jsonName: 'domain' }
            ]
          }
        ]
      })
    ]
  })
);

type QuotaFailure = Message<'google.rpc.QuotaFailure'> & { violations: { subject: string; description: string }[] };

export const QuotaFailureSchema = registry.getMessage('google.rpc.QuotaFailure') as GenMessage<QuotaFailure>;

type RetryInfo = Message<'google.rpc.RetryInfo'> & { retryDelay?: Duration };

export const RetryInfoSchema = registry.getMessage('google.rpc.RetryInfo') as GenMessage<RetryInfo>;

type ErrorInfo = Message<'google.rpc.ErrorInfo'> & { reason: string; domain: string };

export const ErrorInfoSchema = registry.getMessage('google.rpc.ErrorInfo') as GenMessage<ErrorInfo>;

/** The ErrorInfo reason of a cursor the server cannot serve. The client then pulls again from the start. */
export const CURSOR_EXPIRED = 'CURSOR_EXPIRED';

/** The ErrorInfo reason of a call a club owner must not make before handing the club off: leave it or delete the account. */
export const CLUB_OWNER = 'CLUB_OWNER';

/** The ErrorInfo reason of a wrong password on a call that asks for the current password. */
export const WRONG_PASSWORD = 'WRONG_PASSWORD';

/** The ErrorInfo reason of a sign up without a valid proof of work. */
export const PROOF_OF_WORK = 'PROOF_OF_WORK';

/** The ErrorInfo reason of a sign up with an email domain the server refuses, such as a throw-away mailbox. */
export const EMAIL_DOMAIN = 'EMAIL_DOMAIN';

/** The ErrorInfo reason of a join or an accept when the club has as many members as the server allows. */
export const CLUB_FULL = 'CLUB_FULL';
/** ErrorInfo reason of FAILED_PRECONDITION for a write by a member of a read-only club. */
export const CLUB_READ_ONLY = 'CLUB_READ_ONLY';
