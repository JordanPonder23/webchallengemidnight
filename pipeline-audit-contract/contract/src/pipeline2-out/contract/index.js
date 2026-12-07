import * as __compactRuntime from '@midnight-ntwrk/compact-runtime';
__compactRuntime.checkRuntimeVersion('0.16.0');

const _descriptor_0 = new __compactRuntime.CompactTypeBytes(32);

const _descriptor_1 = new __compactRuntime.CompactTypeUnsignedInteger(18446744073709551615n, 8);

const _descriptor_2 = new __compactRuntime.CompactTypeEnum(2, 1);

const _descriptor_3 = new __compactRuntime.CompactTypeEnum(2, 1);

const _descriptor_4 = __compactRuntime.CompactTypeField;

const _descriptor_5 = __compactRuntime.CompactTypeBoolean;

const _descriptor_6 = new __compactRuntime.CompactTypeEnum(3, 1);

const _descriptor_7 = new __compactRuntime.CompactTypeEnum(2, 1);

const _descriptor_8 = new __compactRuntime.CompactTypeUnsignedInteger(65535n, 2);

class _MembershipLogEntry_0 {
  alignment() {
    return _descriptor_0.alignment().concat(_descriptor_0.alignment().concat(_descriptor_0.alignment()));
  }
  fromValue(value_0) {
    return {
      identityHash: _descriptor_0.fromValue(value_0),
      levelCommitment: _descriptor_0.fromValue(value_0),
      actingAdmin: _descriptor_0.fromValue(value_0)
    }
  }
  toValue(value_0) {
    return _descriptor_0.toValue(value_0.identityHash).concat(_descriptor_0.toValue(value_0.levelCommitment).concat(_descriptor_0.toValue(value_0.actingAdmin)));
  }
}

const _descriptor_9 = new _MembershipLogEntry_0();

const _descriptor_10 = new __compactRuntime.CompactTypeUnsignedInteger(255n, 1);

const _descriptor_11 = __compactRuntime.CompactTypeJubjubPoint;

class _MemberAccessCommitValue_0 {
  alignment() {
    return _descriptor_3.alignment();
  }
  fromValue(value_0) {
    return {
      level: _descriptor_3.fromValue(value_0)
    }
  }
  toValue(value_0) {
    return _descriptor_3.toValue(value_0.level);
  }
}

const _descriptor_12 = new _MemberAccessCommitValue_0();

class _ProjectInfoCommitValue_0 {
  alignment() {
    return _descriptor_0.alignment().concat(_descriptor_0.alignment().concat(_descriptor_0.alignment()));
  }
  fromValue(value_0) {
    return {
      nameHash: _descriptor_0.fromValue(value_0),
      descriptionHash: _descriptor_0.fromValue(value_0),
      scopeHash: _descriptor_0.fromValue(value_0)
    }
  }
  toValue(value_0) {
    return _descriptor_0.toValue(value_0.nameHash).concat(_descriptor_0.toValue(value_0.descriptionHash).concat(_descriptor_0.toValue(value_0.scopeHash)));
  }
}

const _descriptor_13 = new _ProjectInfoCommitValue_0();

class _PubKeyBytes_0 {
  alignment() {
    return _descriptor_4.alignment().concat(_descriptor_4.alignment());
  }
  fromValue(value_0) {
    return {
      x: _descriptor_4.fromValue(value_0),
      y: _descriptor_4.fromValue(value_0)
    }
  }
  toValue(value_0) {
    return _descriptor_4.toValue(value_0.x).concat(_descriptor_4.toValue(value_0.y));
  }
}

const _descriptor_14 = new _PubKeyBytes_0();

class _TaskCommitValue_0 {
  alignment() {
    return _descriptor_0.alignment().concat(_descriptor_0.alignment().concat(_descriptor_0.alignment().concat(_descriptor_1.alignment().concat(_descriptor_2.alignment().concat(_descriptor_0.alignment().concat(_descriptor_0.alignment()))))));
  }
  fromValue(value_0) {
    return {
      taskId: _descriptor_0.fromValue(value_0),
      segmentId: _descriptor_0.fromValue(value_0),
      contractorId: _descriptor_0.fromValue(value_0),
      timestamp: _descriptor_1.fromValue(value_0),
      status: _descriptor_2.fromValue(value_0),
      reportHash: _descriptor_0.fromValue(value_0),
      measurementsHash: _descriptor_0.fromValue(value_0)
    }
  }
  toValue(value_0) {
    return _descriptor_0.toValue(value_0.taskId).concat(_descriptor_0.toValue(value_0.segmentId).concat(_descriptor_0.toValue(value_0.contractorId).concat(_descriptor_1.toValue(value_0.timestamp).concat(_descriptor_2.toValue(value_0.status).concat(_descriptor_0.toValue(value_0.reportHash).concat(_descriptor_0.toValue(value_0.measurementsHash)))))));
  }
}

const _descriptor_15 = new _TaskCommitValue_0();

class _SetMemberAccessPayload_0 {
  alignment() {
    return _descriptor_4.alignment().concat(_descriptor_0.alignment().concat(_descriptor_3.alignment().concat(_descriptor_0.alignment())));
  }
  fromValue(value_0) {
    return {
      tag: _descriptor_4.fromValue(value_0),
      targetKeyId: _descriptor_0.fromValue(value_0),
      level: _descriptor_3.fromValue(value_0),
      rand: _descriptor_0.fromValue(value_0)
    }
  }
  toValue(value_0) {
    return _descriptor_4.toValue(value_0.tag).concat(_descriptor_0.toValue(value_0.targetKeyId).concat(_descriptor_3.toValue(value_0.level).concat(_descriptor_0.toValue(value_0.rand))));
  }
}

const _descriptor_16 = new _SetMemberAccessPayload_0();

class _SetProjectInfoPayload_0 {
  alignment() {
    return _descriptor_4.alignment().concat(_descriptor_0.alignment().concat(_descriptor_0.alignment().concat(_descriptor_0.alignment().concat(_descriptor_0.alignment()))));
  }
  fromValue(value_0) {
    return {
      tag: _descriptor_4.fromValue(value_0),
      nameHash: _descriptor_0.fromValue(value_0),
      descriptionHash: _descriptor_0.fromValue(value_0),
      scopeHash: _descriptor_0.fromValue(value_0),
      rand: _descriptor_0.fromValue(value_0)
    }
  }
  toValue(value_0) {
    return _descriptor_4.toValue(value_0.tag).concat(_descriptor_0.toValue(value_0.nameHash).concat(_descriptor_0.toValue(value_0.descriptionHash).concat(_descriptor_0.toValue(value_0.scopeHash).concat(_descriptor_0.toValue(value_0.rand)))));
  }
}

const _descriptor_17 = new _SetProjectInfoPayload_0();

class _ProposeOnboardPayload_0 {
  alignment() {
    return _descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_6.alignment())));
  }
  fromValue(value_0) {
    return {
      tag: _descriptor_4.fromValue(value_0),
      newUserPubKeyX: _descriptor_4.fromValue(value_0),
      newUserPubKeyY: _descriptor_4.fromValue(value_0),
      requestedRole: _descriptor_6.fromValue(value_0)
    }
  }
  toValue(value_0) {
    return _descriptor_4.toValue(value_0.tag).concat(_descriptor_4.toValue(value_0.newUserPubKeyX).concat(_descriptor_4.toValue(value_0.newUserPubKeyY).concat(_descriptor_6.toValue(value_0.requestedRole))));
  }
}

const _descriptor_18 = new _ProposeOnboardPayload_0();

class _ApprovePendingOnboardPayload_0 {
  alignment() {
    return _descriptor_0.alignment();
  }
  fromValue(value_0) {
    return {
      targetKeyId: _descriptor_0.fromValue(value_0)
    }
  }
  toValue(value_0) {
    return _descriptor_0.toValue(value_0.targetKeyId);
  }
}

const _descriptor_19 = new _ApprovePendingOnboardPayload_0();

class _DisclosurePayload_0 {
  alignment() {
    return _descriptor_0.alignment().concat(_descriptor_7.alignment());
  }
  fromValue(value_0) {
    return {
      taskId: _descriptor_0.fromValue(value_0),
      field: _descriptor_7.fromValue(value_0)
    }
  }
  toValue(value_0) {
    return _descriptor_0.toValue(value_0.taskId).concat(_descriptor_7.toValue(value_0.field));
  }
}

const _descriptor_20 = new _DisclosurePayload_0();

class _SetIdentityStatusPayload_0 {
  alignment() {
    return _descriptor_0.alignment().concat(_descriptor_5.alignment());
  }
  fromValue(value_0) {
    return {
      targetKeyId: _descriptor_0.fromValue(value_0),
      active: _descriptor_5.fromValue(value_0)
    }
  }
  toValue(value_0) {
    return _descriptor_0.toValue(value_0.targetKeyId).concat(_descriptor_5.toValue(value_0.active));
  }
}

const _descriptor_21 = new _SetIdentityStatusPayload_0();

class _tuple_0 {
  alignment() {
    return _descriptor_4.alignment().concat(_descriptor_4.alignment());
  }
  fromValue(value_0) {
    return [
      _descriptor_4.fromValue(value_0),
      _descriptor_4.fromValue(value_0)
    ]
  }
  toValue(value_0) {
    return _descriptor_4.toValue(value_0[0]).concat(_descriptor_4.toValue(value_0[1]));
  }
}

const _descriptor_22 = new _tuple_0();

class _SubmitTaskPayload_0 {
  alignment() {
    return _descriptor_0.alignment().concat(_descriptor_0.alignment().concat(_descriptor_1.alignment().concat(_descriptor_2.alignment().concat(_descriptor_0.alignment().concat(_descriptor_0.alignment().concat(_descriptor_0.alignment()))))));
  }
  fromValue(value_0) {
    return {
      taskId: _descriptor_0.fromValue(value_0),
      segmentId: _descriptor_0.fromValue(value_0),
      timestamp: _descriptor_1.fromValue(value_0),
      status: _descriptor_2.fromValue(value_0),
      reportHash: _descriptor_0.fromValue(value_0),
      measurementsHash: _descriptor_0.fromValue(value_0),
      rand: _descriptor_0.fromValue(value_0)
    }
  }
  toValue(value_0) {
    return _descriptor_0.toValue(value_0.taskId).concat(_descriptor_0.toValue(value_0.segmentId).concat(_descriptor_1.toValue(value_0.timestamp).concat(_descriptor_2.toValue(value_0.status).concat(_descriptor_0.toValue(value_0.reportHash).concat(_descriptor_0.toValue(value_0.measurementsHash).concat(_descriptor_0.toValue(value_0.rand)))))));
  }
}

const _descriptor_23 = new _SubmitTaskPayload_0();

class _ChallengeMsg_0 {
  alignment() {
    return _descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_1.alignment().concat(_descriptor_4.alignment())))));
  }
  fromValue(value_0) {
    return {
      sigRx: _descriptor_4.fromValue(value_0),
      sigRy: _descriptor_4.fromValue(value_0),
      pubKeyX: _descriptor_4.fromValue(value_0),
      pubKeyY: _descriptor_4.fromValue(value_0),
      nonce: _descriptor_1.fromValue(value_0),
      payloadDigest: _descriptor_4.fromValue(value_0)
    }
  }
  toValue(value_0) {
    return _descriptor_4.toValue(value_0.sigRx).concat(_descriptor_4.toValue(value_0.sigRy).concat(_descriptor_4.toValue(value_0.pubKeyX).concat(_descriptor_4.toValue(value_0.pubKeyY).concat(_descriptor_1.toValue(value_0.nonce).concat(_descriptor_4.toValue(value_0.payloadDigest))))));
  }
}

const _descriptor_24 = new _ChallengeMsg_0();

class _tuple_1 {
  alignment() {
    return _descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_6.alignment()));
  }
  fromValue(value_0) {
    return [
      _descriptor_4.fromValue(value_0),
      _descriptor_4.fromValue(value_0),
      _descriptor_6.fromValue(value_0)
    ]
  }
  toValue(value_0) {
    return _descriptor_4.toValue(value_0[0]).concat(_descriptor_4.toValue(value_0[1]).concat(_descriptor_6.toValue(value_0[2])));
  }
}

const _descriptor_25 = new _tuple_1();

class _Either_0 {
  alignment() {
    return _descriptor_5.alignment().concat(_descriptor_0.alignment().concat(_descriptor_0.alignment()));
  }
  fromValue(value_0) {
    return {
      is_left: _descriptor_5.fromValue(value_0),
      left: _descriptor_0.fromValue(value_0),
      right: _descriptor_0.fromValue(value_0)
    }
  }
  toValue(value_0) {
    return _descriptor_5.toValue(value_0.is_left).concat(_descriptor_0.toValue(value_0.left).concat(_descriptor_0.toValue(value_0.right)));
  }
}

const _descriptor_26 = new _Either_0();

const _descriptor_27 = new __compactRuntime.CompactTypeUnsignedInteger(340282366920938463463374607431768211455n, 16);

class _ContractAddress_0 {
  alignment() {
    return _descriptor_0.alignment();
  }
  fromValue(value_0) {
    return {
      bytes: _descriptor_0.fromValue(value_0)
    }
  }
  toValue(value_0) {
    return _descriptor_0.toValue(value_0.bytes);
  }
}

const _descriptor_28 = new _ContractAddress_0();

export class Contract {
  witnesses;
  constructor(...args_0) {
    if (args_0.length !== 1) {
      throw new __compactRuntime.CompactError(`Contract constructor: expected 1 argument, received ${args_0.length}`);
    }
    const witnesses_0 = args_0[0];
    if (typeof(witnesses_0) !== 'object') {
      throw new __compactRuntime.CompactError('first (witnesses) argument to Contract constructor is not an object');
    }
    this.witnesses = witnesses_0;
    this.circuits = {
      bootstrapAdmin: (...args_1) => {
        if (args_1.length !== 7) {
          throw new __compactRuntime.CompactError(`bootstrapAdmin: expected 7 arguments (as invoked from Typescript), received ${args_1.length}`);
        }
        const contextOrig_0 = args_1[0];
        const pubKeyX_0 = args_1[1];
        const pubKeyY_0 = args_1[2];
        const sigRx_0 = args_1[3];
        const sigRy_0 = args_1[4];
        const sigS_0 = args_1[5];
        const nonce_0 = args_1[6];
        if (!(typeof(contextOrig_0) === 'object' && contextOrig_0.currentQueryContext != undefined)) {
          __compactRuntime.typeError('bootstrapAdmin',
                                     'argument 1 (as invoked from Typescript)',
                                     'pipeline2.compact line 814 char 1',
                                     'CircuitContext',
                                     contextOrig_0)
        }
        if (!(typeof(pubKeyX_0) === 'bigint' && pubKeyX_0 >= 0 && pubKeyX_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('bootstrapAdmin',
                                     'argument 1 (argument 2 as invoked from Typescript)',
                                     'pipeline2.compact line 814 char 1',
                                     'Field',
                                     pubKeyX_0)
        }
        if (!(typeof(pubKeyY_0) === 'bigint' && pubKeyY_0 >= 0 && pubKeyY_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('bootstrapAdmin',
                                     'argument 2 (argument 3 as invoked from Typescript)',
                                     'pipeline2.compact line 814 char 1',
                                     'Field',
                                     pubKeyY_0)
        }
        if (!(typeof(sigRx_0) === 'bigint' && sigRx_0 >= 0 && sigRx_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('bootstrapAdmin',
                                     'argument 3 (argument 4 as invoked from Typescript)',
                                     'pipeline2.compact line 814 char 1',
                                     'Field',
                                     sigRx_0)
        }
        if (!(typeof(sigRy_0) === 'bigint' && sigRy_0 >= 0 && sigRy_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('bootstrapAdmin',
                                     'argument 4 (argument 5 as invoked from Typescript)',
                                     'pipeline2.compact line 814 char 1',
                                     'Field',
                                     sigRy_0)
        }
        if (!(typeof(sigS_0) === 'bigint' && sigS_0 >= 0 && sigS_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('bootstrapAdmin',
                                     'argument 5 (argument 6 as invoked from Typescript)',
                                     'pipeline2.compact line 814 char 1',
                                     'Field',
                                     sigS_0)
        }
        if (!(typeof(nonce_0) === 'bigint' && nonce_0 >= 0n && nonce_0 <= 18446744073709551615n)) {
          __compactRuntime.typeError('bootstrapAdmin',
                                     'argument 6 (argument 7 as invoked from Typescript)',
                                     'pipeline2.compact line 814 char 1',
                                     'Uint<0..18446744073709551616>',
                                     nonce_0)
        }
        const context = { ...contextOrig_0, gasCost: __compactRuntime.emptyRunningCost() };
        const partialProofData = {
          input: {
            value: _descriptor_4.toValue(pubKeyX_0).concat(_descriptor_4.toValue(pubKeyY_0).concat(_descriptor_4.toValue(sigRx_0).concat(_descriptor_4.toValue(sigRy_0).concat(_descriptor_4.toValue(sigS_0).concat(_descriptor_1.toValue(nonce_0)))))),
            alignment: _descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_1.alignment())))))
          },
          output: undefined,
          publicTranscript: [],
          privateTranscriptOutputs: []
        };
        const result_0 = this._bootstrapAdmin_0(context,
                                                partialProofData,
                                                pubKeyX_0,
                                                pubKeyY_0,
                                                sigRx_0,
                                                sigRy_0,
                                                sigS_0,
                                                nonce_0);
        partialProofData.output = { value: [], alignment: [] };
        return { result: result_0, context: context, proofData: partialProofData, gasCost: context.gasCost };
      },
      onboardUser: (...args_1) => {
        if (args_1.length !== 10) {
          throw new __compactRuntime.CompactError(`onboardUser: expected 10 arguments (as invoked from Typescript), received ${args_1.length}`);
        }
        const contextOrig_0 = args_1[0];
        const pubKeyX_0 = args_1[1];
        const pubKeyY_0 = args_1[2];
        const sigRx_0 = args_1[3];
        const sigRy_0 = args_1[4];
        const sigS_0 = args_1[5];
        const nonce_0 = args_1[6];
        const newUserPubKeyX_0 = args_1[7];
        const newUserPubKeyY_0 = args_1[8];
        const newRole_0 = args_1[9];
        if (!(typeof(contextOrig_0) === 'object' && contextOrig_0.currentQueryContext != undefined)) {
          __compactRuntime.typeError('onboardUser',
                                     'argument 1 (as invoked from Typescript)',
                                     'pipeline2.compact line 832 char 1',
                                     'CircuitContext',
                                     contextOrig_0)
        }
        if (!(typeof(pubKeyX_0) === 'bigint' && pubKeyX_0 >= 0 && pubKeyX_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('onboardUser',
                                     'argument 1 (argument 2 as invoked from Typescript)',
                                     'pipeline2.compact line 832 char 1',
                                     'Field',
                                     pubKeyX_0)
        }
        if (!(typeof(pubKeyY_0) === 'bigint' && pubKeyY_0 >= 0 && pubKeyY_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('onboardUser',
                                     'argument 2 (argument 3 as invoked from Typescript)',
                                     'pipeline2.compact line 832 char 1',
                                     'Field',
                                     pubKeyY_0)
        }
        if (!(typeof(sigRx_0) === 'bigint' && sigRx_0 >= 0 && sigRx_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('onboardUser',
                                     'argument 3 (argument 4 as invoked from Typescript)',
                                     'pipeline2.compact line 832 char 1',
                                     'Field',
                                     sigRx_0)
        }
        if (!(typeof(sigRy_0) === 'bigint' && sigRy_0 >= 0 && sigRy_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('onboardUser',
                                     'argument 4 (argument 5 as invoked from Typescript)',
                                     'pipeline2.compact line 832 char 1',
                                     'Field',
                                     sigRy_0)
        }
        if (!(typeof(sigS_0) === 'bigint' && sigS_0 >= 0 && sigS_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('onboardUser',
                                     'argument 5 (argument 6 as invoked from Typescript)',
                                     'pipeline2.compact line 832 char 1',
                                     'Field',
                                     sigS_0)
        }
        if (!(typeof(nonce_0) === 'bigint' && nonce_0 >= 0n && nonce_0 <= 18446744073709551615n)) {
          __compactRuntime.typeError('onboardUser',
                                     'argument 6 (argument 7 as invoked from Typescript)',
                                     'pipeline2.compact line 832 char 1',
                                     'Uint<0..18446744073709551616>',
                                     nonce_0)
        }
        if (!(typeof(newUserPubKeyX_0) === 'bigint' && newUserPubKeyX_0 >= 0 && newUserPubKeyX_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('onboardUser',
                                     'argument 7 (argument 8 as invoked from Typescript)',
                                     'pipeline2.compact line 832 char 1',
                                     'Field',
                                     newUserPubKeyX_0)
        }
        if (!(typeof(newUserPubKeyY_0) === 'bigint' && newUserPubKeyY_0 >= 0 && newUserPubKeyY_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('onboardUser',
                                     'argument 8 (argument 9 as invoked from Typescript)',
                                     'pipeline2.compact line 832 char 1',
                                     'Field',
                                     newUserPubKeyY_0)
        }
        if (!(typeof(newRole_0) === 'number' && newRole_0 >= 0 && newRole_0 <= 3)) {
          __compactRuntime.typeError('onboardUser',
                                     'argument 9 (argument 10 as invoked from Typescript)',
                                     'pipeline2.compact line 832 char 1',
                                     'Enum<Role, CONTRACTOR, AUDITOR, ADMIN, HR>',
                                     newRole_0)
        }
        const context = { ...contextOrig_0, gasCost: __compactRuntime.emptyRunningCost() };
        const partialProofData = {
          input: {
            value: _descriptor_4.toValue(pubKeyX_0).concat(_descriptor_4.toValue(pubKeyY_0).concat(_descriptor_4.toValue(sigRx_0).concat(_descriptor_4.toValue(sigRy_0).concat(_descriptor_4.toValue(sigS_0).concat(_descriptor_1.toValue(nonce_0).concat(_descriptor_4.toValue(newUserPubKeyX_0).concat(_descriptor_4.toValue(newUserPubKeyY_0).concat(_descriptor_6.toValue(newRole_0))))))))),
            alignment: _descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_1.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_6.alignment()))))))))
          },
          output: undefined,
          publicTranscript: [],
          privateTranscriptOutputs: []
        };
        const result_0 = this._onboardUser_0(context,
                                             partialProofData,
                                             pubKeyX_0,
                                             pubKeyY_0,
                                             sigRx_0,
                                             sigRy_0,
                                             sigS_0,
                                             nonce_0,
                                             newUserPubKeyX_0,
                                             newUserPubKeyY_0,
                                             newRole_0);
        partialProofData.output = { value: [], alignment: [] };
        return { result: result_0, context: context, proofData: partialProofData, gasCost: context.gasCost };
      },
      addContractor: (...args_1) => {
        if (args_1.length !== 9) {
          throw new __compactRuntime.CompactError(`addContractor: expected 9 arguments (as invoked from Typescript), received ${args_1.length}`);
        }
        const contextOrig_0 = args_1[0];
        const pubKeyX_0 = args_1[1];
        const pubKeyY_0 = args_1[2];
        const sigRx_0 = args_1[3];
        const sigRy_0 = args_1[4];
        const sigS_0 = args_1[5];
        const nonce_0 = args_1[6];
        const vendorPubKeyX_0 = args_1[7];
        const vendorPubKeyY_0 = args_1[8];
        if (!(typeof(contextOrig_0) === 'object' && contextOrig_0.currentQueryContext != undefined)) {
          __compactRuntime.typeError('addContractor',
                                     'argument 1 (as invoked from Typescript)',
                                     'pipeline2.compact line 864 char 1',
                                     'CircuitContext',
                                     contextOrig_0)
        }
        if (!(typeof(pubKeyX_0) === 'bigint' && pubKeyX_0 >= 0 && pubKeyX_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('addContractor',
                                     'argument 1 (argument 2 as invoked from Typescript)',
                                     'pipeline2.compact line 864 char 1',
                                     'Field',
                                     pubKeyX_0)
        }
        if (!(typeof(pubKeyY_0) === 'bigint' && pubKeyY_0 >= 0 && pubKeyY_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('addContractor',
                                     'argument 2 (argument 3 as invoked from Typescript)',
                                     'pipeline2.compact line 864 char 1',
                                     'Field',
                                     pubKeyY_0)
        }
        if (!(typeof(sigRx_0) === 'bigint' && sigRx_0 >= 0 && sigRx_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('addContractor',
                                     'argument 3 (argument 4 as invoked from Typescript)',
                                     'pipeline2.compact line 864 char 1',
                                     'Field',
                                     sigRx_0)
        }
        if (!(typeof(sigRy_0) === 'bigint' && sigRy_0 >= 0 && sigRy_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('addContractor',
                                     'argument 4 (argument 5 as invoked from Typescript)',
                                     'pipeline2.compact line 864 char 1',
                                     'Field',
                                     sigRy_0)
        }
        if (!(typeof(sigS_0) === 'bigint' && sigS_0 >= 0 && sigS_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('addContractor',
                                     'argument 5 (argument 6 as invoked from Typescript)',
                                     'pipeline2.compact line 864 char 1',
                                     'Field',
                                     sigS_0)
        }
        if (!(typeof(nonce_0) === 'bigint' && nonce_0 >= 0n && nonce_0 <= 18446744073709551615n)) {
          __compactRuntime.typeError('addContractor',
                                     'argument 6 (argument 7 as invoked from Typescript)',
                                     'pipeline2.compact line 864 char 1',
                                     'Uint<0..18446744073709551616>',
                                     nonce_0)
        }
        if (!(typeof(vendorPubKeyX_0) === 'bigint' && vendorPubKeyX_0 >= 0 && vendorPubKeyX_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('addContractor',
                                     'argument 7 (argument 8 as invoked from Typescript)',
                                     'pipeline2.compact line 864 char 1',
                                     'Field',
                                     vendorPubKeyX_0)
        }
        if (!(typeof(vendorPubKeyY_0) === 'bigint' && vendorPubKeyY_0 >= 0 && vendorPubKeyY_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('addContractor',
                                     'argument 8 (argument 9 as invoked from Typescript)',
                                     'pipeline2.compact line 864 char 1',
                                     'Field',
                                     vendorPubKeyY_0)
        }
        const context = { ...contextOrig_0, gasCost: __compactRuntime.emptyRunningCost() };
        const partialProofData = {
          input: {
            value: _descriptor_4.toValue(pubKeyX_0).concat(_descriptor_4.toValue(pubKeyY_0).concat(_descriptor_4.toValue(sigRx_0).concat(_descriptor_4.toValue(sigRy_0).concat(_descriptor_4.toValue(sigS_0).concat(_descriptor_1.toValue(nonce_0).concat(_descriptor_4.toValue(vendorPubKeyX_0).concat(_descriptor_4.toValue(vendorPubKeyY_0)))))))),
            alignment: _descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_1.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment())))))))
          },
          output: undefined,
          publicTranscript: [],
          privateTranscriptOutputs: []
        };
        const result_0 = this._addContractor_0(context,
                                               partialProofData,
                                               pubKeyX_0,
                                               pubKeyY_0,
                                               sigRx_0,
                                               sigRy_0,
                                               sigS_0,
                                               nonce_0,
                                               vendorPubKeyX_0,
                                               vendorPubKeyY_0);
        partialProofData.output = { value: [], alignment: [] };
        return { result: result_0, context: context, proofData: partialProofData, gasCost: context.gasCost };
      },
      setIdentityStatus: (...args_1) => {
        if (args_1.length !== 9) {
          throw new __compactRuntime.CompactError(`setIdentityStatus: expected 9 arguments (as invoked from Typescript), received ${args_1.length}`);
        }
        const contextOrig_0 = args_1[0];
        const pubKeyX_0 = args_1[1];
        const pubKeyY_0 = args_1[2];
        const sigRx_0 = args_1[3];
        const sigRy_0 = args_1[4];
        const sigS_0 = args_1[5];
        const nonce_0 = args_1[6];
        const targetKeyId_0 = args_1[7];
        const active_0 = args_1[8];
        if (!(typeof(contextOrig_0) === 'object' && contextOrig_0.currentQueryContext != undefined)) {
          __compactRuntime.typeError('setIdentityStatus',
                                     'argument 1 (as invoked from Typescript)',
                                     'pipeline2.compact line 898 char 1',
                                     'CircuitContext',
                                     contextOrig_0)
        }
        if (!(typeof(pubKeyX_0) === 'bigint' && pubKeyX_0 >= 0 && pubKeyX_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('setIdentityStatus',
                                     'argument 1 (argument 2 as invoked from Typescript)',
                                     'pipeline2.compact line 898 char 1',
                                     'Field',
                                     pubKeyX_0)
        }
        if (!(typeof(pubKeyY_0) === 'bigint' && pubKeyY_0 >= 0 && pubKeyY_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('setIdentityStatus',
                                     'argument 2 (argument 3 as invoked from Typescript)',
                                     'pipeline2.compact line 898 char 1',
                                     'Field',
                                     pubKeyY_0)
        }
        if (!(typeof(sigRx_0) === 'bigint' && sigRx_0 >= 0 && sigRx_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('setIdentityStatus',
                                     'argument 3 (argument 4 as invoked from Typescript)',
                                     'pipeline2.compact line 898 char 1',
                                     'Field',
                                     sigRx_0)
        }
        if (!(typeof(sigRy_0) === 'bigint' && sigRy_0 >= 0 && sigRy_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('setIdentityStatus',
                                     'argument 4 (argument 5 as invoked from Typescript)',
                                     'pipeline2.compact line 898 char 1',
                                     'Field',
                                     sigRy_0)
        }
        if (!(typeof(sigS_0) === 'bigint' && sigS_0 >= 0 && sigS_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('setIdentityStatus',
                                     'argument 5 (argument 6 as invoked from Typescript)',
                                     'pipeline2.compact line 898 char 1',
                                     'Field',
                                     sigS_0)
        }
        if (!(typeof(nonce_0) === 'bigint' && nonce_0 >= 0n && nonce_0 <= 18446744073709551615n)) {
          __compactRuntime.typeError('setIdentityStatus',
                                     'argument 6 (argument 7 as invoked from Typescript)',
                                     'pipeline2.compact line 898 char 1',
                                     'Uint<0..18446744073709551616>',
                                     nonce_0)
        }
        if (!(targetKeyId_0.buffer instanceof ArrayBuffer && targetKeyId_0.BYTES_PER_ELEMENT === 1 && targetKeyId_0.length === 32)) {
          __compactRuntime.typeError('setIdentityStatus',
                                     'argument 7 (argument 8 as invoked from Typescript)',
                                     'pipeline2.compact line 898 char 1',
                                     'Bytes<32>',
                                     targetKeyId_0)
        }
        if (!(typeof(active_0) === 'boolean')) {
          __compactRuntime.typeError('setIdentityStatus',
                                     'argument 8 (argument 9 as invoked from Typescript)',
                                     'pipeline2.compact line 898 char 1',
                                     'Boolean',
                                     active_0)
        }
        const context = { ...contextOrig_0, gasCost: __compactRuntime.emptyRunningCost() };
        const partialProofData = {
          input: {
            value: _descriptor_4.toValue(pubKeyX_0).concat(_descriptor_4.toValue(pubKeyY_0).concat(_descriptor_4.toValue(sigRx_0).concat(_descriptor_4.toValue(sigRy_0).concat(_descriptor_4.toValue(sigS_0).concat(_descriptor_1.toValue(nonce_0).concat(_descriptor_0.toValue(targetKeyId_0).concat(_descriptor_5.toValue(active_0)))))))),
            alignment: _descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_1.alignment().concat(_descriptor_0.alignment().concat(_descriptor_5.alignment())))))))
          },
          output: undefined,
          publicTranscript: [],
          privateTranscriptOutputs: []
        };
        const result_0 = this._setIdentityStatus_0(context,
                                                   partialProofData,
                                                   pubKeyX_0,
                                                   pubKeyY_0,
                                                   sigRx_0,
                                                   sigRy_0,
                                                   sigS_0,
                                                   nonce_0,
                                                   targetKeyId_0,
                                                   active_0);
        partialProofData.output = { value: [], alignment: [] };
        return { result: result_0, context: context, proofData: partialProofData, gasCost: context.gasCost };
      },
      proposeOnboard: (...args_1) => {
        if (args_1.length !== 10) {
          throw new __compactRuntime.CompactError(`proposeOnboard: expected 10 arguments (as invoked from Typescript), received ${args_1.length}`);
        }
        const contextOrig_0 = args_1[0];
        const pubKeyX_0 = args_1[1];
        const pubKeyY_0 = args_1[2];
        const sigRx_0 = args_1[3];
        const sigRy_0 = args_1[4];
        const sigS_0 = args_1[5];
        const nonce_0 = args_1[6];
        const newUserPubKeyX_0 = args_1[7];
        const newUserPubKeyY_0 = args_1[8];
        const requestedRole_0 = args_1[9];
        if (!(typeof(contextOrig_0) === 'object' && contextOrig_0.currentQueryContext != undefined)) {
          __compactRuntime.typeError('proposeOnboard',
                                     'argument 1 (as invoked from Typescript)',
                                     'pipeline2.compact line 923 char 1',
                                     'CircuitContext',
                                     contextOrig_0)
        }
        if (!(typeof(pubKeyX_0) === 'bigint' && pubKeyX_0 >= 0 && pubKeyX_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('proposeOnboard',
                                     'argument 1 (argument 2 as invoked from Typescript)',
                                     'pipeline2.compact line 923 char 1',
                                     'Field',
                                     pubKeyX_0)
        }
        if (!(typeof(pubKeyY_0) === 'bigint' && pubKeyY_0 >= 0 && pubKeyY_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('proposeOnboard',
                                     'argument 2 (argument 3 as invoked from Typescript)',
                                     'pipeline2.compact line 923 char 1',
                                     'Field',
                                     pubKeyY_0)
        }
        if (!(typeof(sigRx_0) === 'bigint' && sigRx_0 >= 0 && sigRx_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('proposeOnboard',
                                     'argument 3 (argument 4 as invoked from Typescript)',
                                     'pipeline2.compact line 923 char 1',
                                     'Field',
                                     sigRx_0)
        }
        if (!(typeof(sigRy_0) === 'bigint' && sigRy_0 >= 0 && sigRy_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('proposeOnboard',
                                     'argument 4 (argument 5 as invoked from Typescript)',
                                     'pipeline2.compact line 923 char 1',
                                     'Field',
                                     sigRy_0)
        }
        if (!(typeof(sigS_0) === 'bigint' && sigS_0 >= 0 && sigS_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('proposeOnboard',
                                     'argument 5 (argument 6 as invoked from Typescript)',
                                     'pipeline2.compact line 923 char 1',
                                     'Field',
                                     sigS_0)
        }
        if (!(typeof(nonce_0) === 'bigint' && nonce_0 >= 0n && nonce_0 <= 18446744073709551615n)) {
          __compactRuntime.typeError('proposeOnboard',
                                     'argument 6 (argument 7 as invoked from Typescript)',
                                     'pipeline2.compact line 923 char 1',
                                     'Uint<0..18446744073709551616>',
                                     nonce_0)
        }
        if (!(typeof(newUserPubKeyX_0) === 'bigint' && newUserPubKeyX_0 >= 0 && newUserPubKeyX_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('proposeOnboard',
                                     'argument 7 (argument 8 as invoked from Typescript)',
                                     'pipeline2.compact line 923 char 1',
                                     'Field',
                                     newUserPubKeyX_0)
        }
        if (!(typeof(newUserPubKeyY_0) === 'bigint' && newUserPubKeyY_0 >= 0 && newUserPubKeyY_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('proposeOnboard',
                                     'argument 8 (argument 9 as invoked from Typescript)',
                                     'pipeline2.compact line 923 char 1',
                                     'Field',
                                     newUserPubKeyY_0)
        }
        if (!(typeof(requestedRole_0) === 'number' && requestedRole_0 >= 0 && requestedRole_0 <= 3)) {
          __compactRuntime.typeError('proposeOnboard',
                                     'argument 9 (argument 10 as invoked from Typescript)',
                                     'pipeline2.compact line 923 char 1',
                                     'Enum<Role, CONTRACTOR, AUDITOR, ADMIN, HR>',
                                     requestedRole_0)
        }
        const context = { ...contextOrig_0, gasCost: __compactRuntime.emptyRunningCost() };
        const partialProofData = {
          input: {
            value: _descriptor_4.toValue(pubKeyX_0).concat(_descriptor_4.toValue(pubKeyY_0).concat(_descriptor_4.toValue(sigRx_0).concat(_descriptor_4.toValue(sigRy_0).concat(_descriptor_4.toValue(sigS_0).concat(_descriptor_1.toValue(nonce_0).concat(_descriptor_4.toValue(newUserPubKeyX_0).concat(_descriptor_4.toValue(newUserPubKeyY_0).concat(_descriptor_6.toValue(requestedRole_0))))))))),
            alignment: _descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_1.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_6.alignment()))))))))
          },
          output: undefined,
          publicTranscript: [],
          privateTranscriptOutputs: []
        };
        const result_0 = this._proposeOnboard_0(context,
                                                partialProofData,
                                                pubKeyX_0,
                                                pubKeyY_0,
                                                sigRx_0,
                                                sigRy_0,
                                                sigS_0,
                                                nonce_0,
                                                newUserPubKeyX_0,
                                                newUserPubKeyY_0,
                                                requestedRole_0);
        partialProofData.output = { value: [], alignment: [] };
        return { result: result_0, context: context, proofData: partialProofData, gasCost: context.gasCost };
      },
      approvePendingOnboard: (...args_1) => {
        if (args_1.length !== 8) {
          throw new __compactRuntime.CompactError(`approvePendingOnboard: expected 8 arguments (as invoked from Typescript), received ${args_1.length}`);
        }
        const contextOrig_0 = args_1[0];
        const pubKeyX_0 = args_1[1];
        const pubKeyY_0 = args_1[2];
        const sigRx_0 = args_1[3];
        const sigRy_0 = args_1[4];
        const sigS_0 = args_1[5];
        const nonce_0 = args_1[6];
        const targetKeyId_0 = args_1[7];
        if (!(typeof(contextOrig_0) === 'object' && contextOrig_0.currentQueryContext != undefined)) {
          __compactRuntime.typeError('approvePendingOnboard',
                                     'argument 1 (as invoked from Typescript)',
                                     'pipeline2.compact line 967 char 1',
                                     'CircuitContext',
                                     contextOrig_0)
        }
        if (!(typeof(pubKeyX_0) === 'bigint' && pubKeyX_0 >= 0 && pubKeyX_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('approvePendingOnboard',
                                     'argument 1 (argument 2 as invoked from Typescript)',
                                     'pipeline2.compact line 967 char 1',
                                     'Field',
                                     pubKeyX_0)
        }
        if (!(typeof(pubKeyY_0) === 'bigint' && pubKeyY_0 >= 0 && pubKeyY_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('approvePendingOnboard',
                                     'argument 2 (argument 3 as invoked from Typescript)',
                                     'pipeline2.compact line 967 char 1',
                                     'Field',
                                     pubKeyY_0)
        }
        if (!(typeof(sigRx_0) === 'bigint' && sigRx_0 >= 0 && sigRx_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('approvePendingOnboard',
                                     'argument 3 (argument 4 as invoked from Typescript)',
                                     'pipeline2.compact line 967 char 1',
                                     'Field',
                                     sigRx_0)
        }
        if (!(typeof(sigRy_0) === 'bigint' && sigRy_0 >= 0 && sigRy_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('approvePendingOnboard',
                                     'argument 4 (argument 5 as invoked from Typescript)',
                                     'pipeline2.compact line 967 char 1',
                                     'Field',
                                     sigRy_0)
        }
        if (!(typeof(sigS_0) === 'bigint' && sigS_0 >= 0 && sigS_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('approvePendingOnboard',
                                     'argument 5 (argument 6 as invoked from Typescript)',
                                     'pipeline2.compact line 967 char 1',
                                     'Field',
                                     sigS_0)
        }
        if (!(typeof(nonce_0) === 'bigint' && nonce_0 >= 0n && nonce_0 <= 18446744073709551615n)) {
          __compactRuntime.typeError('approvePendingOnboard',
                                     'argument 6 (argument 7 as invoked from Typescript)',
                                     'pipeline2.compact line 967 char 1',
                                     'Uint<0..18446744073709551616>',
                                     nonce_0)
        }
        if (!(targetKeyId_0.buffer instanceof ArrayBuffer && targetKeyId_0.BYTES_PER_ELEMENT === 1 && targetKeyId_0.length === 32)) {
          __compactRuntime.typeError('approvePendingOnboard',
                                     'argument 7 (argument 8 as invoked from Typescript)',
                                     'pipeline2.compact line 967 char 1',
                                     'Bytes<32>',
                                     targetKeyId_0)
        }
        const context = { ...contextOrig_0, gasCost: __compactRuntime.emptyRunningCost() };
        const partialProofData = {
          input: {
            value: _descriptor_4.toValue(pubKeyX_0).concat(_descriptor_4.toValue(pubKeyY_0).concat(_descriptor_4.toValue(sigRx_0).concat(_descriptor_4.toValue(sigRy_0).concat(_descriptor_4.toValue(sigS_0).concat(_descriptor_1.toValue(nonce_0).concat(_descriptor_0.toValue(targetKeyId_0))))))),
            alignment: _descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_1.alignment().concat(_descriptor_0.alignment()))))))
          },
          output: undefined,
          publicTranscript: [],
          privateTranscriptOutputs: []
        };
        const result_0 = this._approvePendingOnboard_0(context,
                                                       partialProofData,
                                                       pubKeyX_0,
                                                       pubKeyY_0,
                                                       sigRx_0,
                                                       sigRy_0,
                                                       sigS_0,
                                                       nonce_0,
                                                       targetKeyId_0);
        partialProofData.output = { value: [], alignment: [] };
        return { result: result_0, context: context, proofData: partialProofData, gasCost: context.gasCost };
      },
      setMemberAccess: (...args_1) => {
        if (args_1.length !== 10) {
          throw new __compactRuntime.CompactError(`setMemberAccess: expected 10 arguments (as invoked from Typescript), received ${args_1.length}`);
        }
        const contextOrig_0 = args_1[0];
        const pubKeyX_0 = args_1[1];
        const pubKeyY_0 = args_1[2];
        const sigRx_0 = args_1[3];
        const sigRy_0 = args_1[4];
        const sigS_0 = args_1[5];
        const nonce_0 = args_1[6];
        const targetKeyId_0 = args_1[7];
        const level_0 = args_1[8];
        const rand_0 = args_1[9];
        if (!(typeof(contextOrig_0) === 'object' && contextOrig_0.currentQueryContext != undefined)) {
          __compactRuntime.typeError('setMemberAccess',
                                     'argument 1 (as invoked from Typescript)',
                                     'pipeline2.compact line 1030 char 1',
                                     'CircuitContext',
                                     contextOrig_0)
        }
        if (!(typeof(pubKeyX_0) === 'bigint' && pubKeyX_0 >= 0 && pubKeyX_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('setMemberAccess',
                                     'argument 1 (argument 2 as invoked from Typescript)',
                                     'pipeline2.compact line 1030 char 1',
                                     'Field',
                                     pubKeyX_0)
        }
        if (!(typeof(pubKeyY_0) === 'bigint' && pubKeyY_0 >= 0 && pubKeyY_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('setMemberAccess',
                                     'argument 2 (argument 3 as invoked from Typescript)',
                                     'pipeline2.compact line 1030 char 1',
                                     'Field',
                                     pubKeyY_0)
        }
        if (!(typeof(sigRx_0) === 'bigint' && sigRx_0 >= 0 && sigRx_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('setMemberAccess',
                                     'argument 3 (argument 4 as invoked from Typescript)',
                                     'pipeline2.compact line 1030 char 1',
                                     'Field',
                                     sigRx_0)
        }
        if (!(typeof(sigRy_0) === 'bigint' && sigRy_0 >= 0 && sigRy_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('setMemberAccess',
                                     'argument 4 (argument 5 as invoked from Typescript)',
                                     'pipeline2.compact line 1030 char 1',
                                     'Field',
                                     sigRy_0)
        }
        if (!(typeof(sigS_0) === 'bigint' && sigS_0 >= 0 && sigS_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('setMemberAccess',
                                     'argument 5 (argument 6 as invoked from Typescript)',
                                     'pipeline2.compact line 1030 char 1',
                                     'Field',
                                     sigS_0)
        }
        if (!(typeof(nonce_0) === 'bigint' && nonce_0 >= 0n && nonce_0 <= 18446744073709551615n)) {
          __compactRuntime.typeError('setMemberAccess',
                                     'argument 6 (argument 7 as invoked from Typescript)',
                                     'pipeline2.compact line 1030 char 1',
                                     'Uint<0..18446744073709551616>',
                                     nonce_0)
        }
        if (!(targetKeyId_0.buffer instanceof ArrayBuffer && targetKeyId_0.BYTES_PER_ELEMENT === 1 && targetKeyId_0.length === 32)) {
          __compactRuntime.typeError('setMemberAccess',
                                     'argument 7 (argument 8 as invoked from Typescript)',
                                     'pipeline2.compact line 1030 char 1',
                                     'Bytes<32>',
                                     targetKeyId_0)
        }
        if (!(typeof(level_0) === 'number' && level_0 >= 0 && level_0 <= 2)) {
          __compactRuntime.typeError('setMemberAccess',
                                     'argument 8 (argument 9 as invoked from Typescript)',
                                     'pipeline2.compact line 1030 char 1',
                                     'Enum<AccessLevel, NONE, VIEWER, CONTRIBUTOR>',
                                     level_0)
        }
        if (!(rand_0.buffer instanceof ArrayBuffer && rand_0.BYTES_PER_ELEMENT === 1 && rand_0.length === 32)) {
          __compactRuntime.typeError('setMemberAccess',
                                     'argument 9 (argument 10 as invoked from Typescript)',
                                     'pipeline2.compact line 1030 char 1',
                                     'Bytes<32>',
                                     rand_0)
        }
        const context = { ...contextOrig_0, gasCost: __compactRuntime.emptyRunningCost() };
        const partialProofData = {
          input: {
            value: _descriptor_4.toValue(pubKeyX_0).concat(_descriptor_4.toValue(pubKeyY_0).concat(_descriptor_4.toValue(sigRx_0).concat(_descriptor_4.toValue(sigRy_0).concat(_descriptor_4.toValue(sigS_0).concat(_descriptor_1.toValue(nonce_0).concat(_descriptor_0.toValue(targetKeyId_0).concat(_descriptor_3.toValue(level_0).concat(_descriptor_0.toValue(rand_0))))))))),
            alignment: _descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_1.alignment().concat(_descriptor_0.alignment().concat(_descriptor_3.alignment().concat(_descriptor_0.alignment()))))))))
          },
          output: undefined,
          publicTranscript: [],
          privateTranscriptOutputs: []
        };
        const result_0 = this._setMemberAccess_0(context,
                                                 partialProofData,
                                                 pubKeyX_0,
                                                 pubKeyY_0,
                                                 sigRx_0,
                                                 sigRy_0,
                                                 sigS_0,
                                                 nonce_0,
                                                 targetKeyId_0,
                                                 level_0,
                                                 rand_0);
        partialProofData.output = { value: [], alignment: [] };
        return { result: result_0, context: context, proofData: partialProofData, gasCost: context.gasCost };
      },
      setProjectInfo: (...args_1) => {
        if (args_1.length !== 11) {
          throw new __compactRuntime.CompactError(`setProjectInfo: expected 11 arguments (as invoked from Typescript), received ${args_1.length}`);
        }
        const contextOrig_0 = args_1[0];
        const pubKeyX_0 = args_1[1];
        const pubKeyY_0 = args_1[2];
        const sigRx_0 = args_1[3];
        const sigRy_0 = args_1[4];
        const sigS_0 = args_1[5];
        const nonce_0 = args_1[6];
        const nameHash_0 = args_1[7];
        const descriptionHash_0 = args_1[8];
        const scopeHash_0 = args_1[9];
        const rand_0 = args_1[10];
        if (!(typeof(contextOrig_0) === 'object' && contextOrig_0.currentQueryContext != undefined)) {
          __compactRuntime.typeError('setProjectInfo',
                                     'argument 1 (as invoked from Typescript)',
                                     'pipeline2.compact line 1074 char 1',
                                     'CircuitContext',
                                     contextOrig_0)
        }
        if (!(typeof(pubKeyX_0) === 'bigint' && pubKeyX_0 >= 0 && pubKeyX_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('setProjectInfo',
                                     'argument 1 (argument 2 as invoked from Typescript)',
                                     'pipeline2.compact line 1074 char 1',
                                     'Field',
                                     pubKeyX_0)
        }
        if (!(typeof(pubKeyY_0) === 'bigint' && pubKeyY_0 >= 0 && pubKeyY_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('setProjectInfo',
                                     'argument 2 (argument 3 as invoked from Typescript)',
                                     'pipeline2.compact line 1074 char 1',
                                     'Field',
                                     pubKeyY_0)
        }
        if (!(typeof(sigRx_0) === 'bigint' && sigRx_0 >= 0 && sigRx_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('setProjectInfo',
                                     'argument 3 (argument 4 as invoked from Typescript)',
                                     'pipeline2.compact line 1074 char 1',
                                     'Field',
                                     sigRx_0)
        }
        if (!(typeof(sigRy_0) === 'bigint' && sigRy_0 >= 0 && sigRy_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('setProjectInfo',
                                     'argument 4 (argument 5 as invoked from Typescript)',
                                     'pipeline2.compact line 1074 char 1',
                                     'Field',
                                     sigRy_0)
        }
        if (!(typeof(sigS_0) === 'bigint' && sigS_0 >= 0 && sigS_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('setProjectInfo',
                                     'argument 5 (argument 6 as invoked from Typescript)',
                                     'pipeline2.compact line 1074 char 1',
                                     'Field',
                                     sigS_0)
        }
        if (!(typeof(nonce_0) === 'bigint' && nonce_0 >= 0n && nonce_0 <= 18446744073709551615n)) {
          __compactRuntime.typeError('setProjectInfo',
                                     'argument 6 (argument 7 as invoked from Typescript)',
                                     'pipeline2.compact line 1074 char 1',
                                     'Uint<0..18446744073709551616>',
                                     nonce_0)
        }
        if (!(nameHash_0.buffer instanceof ArrayBuffer && nameHash_0.BYTES_PER_ELEMENT === 1 && nameHash_0.length === 32)) {
          __compactRuntime.typeError('setProjectInfo',
                                     'argument 7 (argument 8 as invoked from Typescript)',
                                     'pipeline2.compact line 1074 char 1',
                                     'Bytes<32>',
                                     nameHash_0)
        }
        if (!(descriptionHash_0.buffer instanceof ArrayBuffer && descriptionHash_0.BYTES_PER_ELEMENT === 1 && descriptionHash_0.length === 32)) {
          __compactRuntime.typeError('setProjectInfo',
                                     'argument 8 (argument 9 as invoked from Typescript)',
                                     'pipeline2.compact line 1074 char 1',
                                     'Bytes<32>',
                                     descriptionHash_0)
        }
        if (!(scopeHash_0.buffer instanceof ArrayBuffer && scopeHash_0.BYTES_PER_ELEMENT === 1 && scopeHash_0.length === 32)) {
          __compactRuntime.typeError('setProjectInfo',
                                     'argument 9 (argument 10 as invoked from Typescript)',
                                     'pipeline2.compact line 1074 char 1',
                                     'Bytes<32>',
                                     scopeHash_0)
        }
        if (!(rand_0.buffer instanceof ArrayBuffer && rand_0.BYTES_PER_ELEMENT === 1 && rand_0.length === 32)) {
          __compactRuntime.typeError('setProjectInfo',
                                     'argument 10 (argument 11 as invoked from Typescript)',
                                     'pipeline2.compact line 1074 char 1',
                                     'Bytes<32>',
                                     rand_0)
        }
        const context = { ...contextOrig_0, gasCost: __compactRuntime.emptyRunningCost() };
        const partialProofData = {
          input: {
            value: _descriptor_4.toValue(pubKeyX_0).concat(_descriptor_4.toValue(pubKeyY_0).concat(_descriptor_4.toValue(sigRx_0).concat(_descriptor_4.toValue(sigRy_0).concat(_descriptor_4.toValue(sigS_0).concat(_descriptor_1.toValue(nonce_0).concat(_descriptor_0.toValue(nameHash_0).concat(_descriptor_0.toValue(descriptionHash_0).concat(_descriptor_0.toValue(scopeHash_0).concat(_descriptor_0.toValue(rand_0)))))))))),
            alignment: _descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_1.alignment().concat(_descriptor_0.alignment().concat(_descriptor_0.alignment().concat(_descriptor_0.alignment().concat(_descriptor_0.alignment())))))))))
          },
          output: undefined,
          publicTranscript: [],
          privateTranscriptOutputs: []
        };
        const result_0 = this._setProjectInfo_0(context,
                                                partialProofData,
                                                pubKeyX_0,
                                                pubKeyY_0,
                                                sigRx_0,
                                                sigRy_0,
                                                sigS_0,
                                                nonce_0,
                                                nameHash_0,
                                                descriptionHash_0,
                                                scopeHash_0,
                                                rand_0);
        partialProofData.output = { value: [], alignment: [] };
        return { result: result_0, context: context, proofData: partialProofData, gasCost: context.gasCost };
      },
      submitTask: (...args_1) => {
        if (args_1.length !== 14) {
          throw new __compactRuntime.CompactError(`submitTask: expected 14 arguments (as invoked from Typescript), received ${args_1.length}`);
        }
        const contextOrig_0 = args_1[0];
        const pubKeyX_0 = args_1[1];
        const pubKeyY_0 = args_1[2];
        const sigRx_0 = args_1[3];
        const sigRy_0 = args_1[4];
        const sigS_0 = args_1[5];
        const nonce_0 = args_1[6];
        const taskId_0 = args_1[7];
        const segmentId_0 = args_1[8];
        const timestamp_0 = args_1[9];
        const status_0 = args_1[10];
        const reportHash_0 = args_1[11];
        const measurementsHash_0 = args_1[12];
        const rand_0 = args_1[13];
        if (!(typeof(contextOrig_0) === 'object' && contextOrig_0.currentQueryContext != undefined)) {
          __compactRuntime.typeError('submitTask',
                                     'argument 1 (as invoked from Typescript)',
                                     'pipeline2.compact line 1111 char 1',
                                     'CircuitContext',
                                     contextOrig_0)
        }
        if (!(typeof(pubKeyX_0) === 'bigint' && pubKeyX_0 >= 0 && pubKeyX_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('submitTask',
                                     'argument 1 (argument 2 as invoked from Typescript)',
                                     'pipeline2.compact line 1111 char 1',
                                     'Field',
                                     pubKeyX_0)
        }
        if (!(typeof(pubKeyY_0) === 'bigint' && pubKeyY_0 >= 0 && pubKeyY_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('submitTask',
                                     'argument 2 (argument 3 as invoked from Typescript)',
                                     'pipeline2.compact line 1111 char 1',
                                     'Field',
                                     pubKeyY_0)
        }
        if (!(typeof(sigRx_0) === 'bigint' && sigRx_0 >= 0 && sigRx_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('submitTask',
                                     'argument 3 (argument 4 as invoked from Typescript)',
                                     'pipeline2.compact line 1111 char 1',
                                     'Field',
                                     sigRx_0)
        }
        if (!(typeof(sigRy_0) === 'bigint' && sigRy_0 >= 0 && sigRy_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('submitTask',
                                     'argument 4 (argument 5 as invoked from Typescript)',
                                     'pipeline2.compact line 1111 char 1',
                                     'Field',
                                     sigRy_0)
        }
        if (!(typeof(sigS_0) === 'bigint' && sigS_0 >= 0 && sigS_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('submitTask',
                                     'argument 5 (argument 6 as invoked from Typescript)',
                                     'pipeline2.compact line 1111 char 1',
                                     'Field',
                                     sigS_0)
        }
        if (!(typeof(nonce_0) === 'bigint' && nonce_0 >= 0n && nonce_0 <= 18446744073709551615n)) {
          __compactRuntime.typeError('submitTask',
                                     'argument 6 (argument 7 as invoked from Typescript)',
                                     'pipeline2.compact line 1111 char 1',
                                     'Uint<0..18446744073709551616>',
                                     nonce_0)
        }
        if (!(taskId_0.buffer instanceof ArrayBuffer && taskId_0.BYTES_PER_ELEMENT === 1 && taskId_0.length === 32)) {
          __compactRuntime.typeError('submitTask',
                                     'argument 7 (argument 8 as invoked from Typescript)',
                                     'pipeline2.compact line 1111 char 1',
                                     'Bytes<32>',
                                     taskId_0)
        }
        if (!(segmentId_0.buffer instanceof ArrayBuffer && segmentId_0.BYTES_PER_ELEMENT === 1 && segmentId_0.length === 32)) {
          __compactRuntime.typeError('submitTask',
                                     'argument 8 (argument 9 as invoked from Typescript)',
                                     'pipeline2.compact line 1111 char 1',
                                     'Bytes<32>',
                                     segmentId_0)
        }
        if (!(typeof(timestamp_0) === 'bigint' && timestamp_0 >= 0n && timestamp_0 <= 18446744073709551615n)) {
          __compactRuntime.typeError('submitTask',
                                     'argument 9 (argument 10 as invoked from Typescript)',
                                     'pipeline2.compact line 1111 char 1',
                                     'Uint<0..18446744073709551616>',
                                     timestamp_0)
        }
        if (!(typeof(status_0) === 'number' && status_0 >= 0 && status_0 <= 2)) {
          __compactRuntime.typeError('submitTask',
                                     'argument 10 (argument 11 as invoked from Typescript)',
                                     'pipeline2.compact line 1111 char 1',
                                     'Enum<Status, PENDING, COMPLETED, FAILED>',
                                     status_0)
        }
        if (!(reportHash_0.buffer instanceof ArrayBuffer && reportHash_0.BYTES_PER_ELEMENT === 1 && reportHash_0.length === 32)) {
          __compactRuntime.typeError('submitTask',
                                     'argument 11 (argument 12 as invoked from Typescript)',
                                     'pipeline2.compact line 1111 char 1',
                                     'Bytes<32>',
                                     reportHash_0)
        }
        if (!(measurementsHash_0.buffer instanceof ArrayBuffer && measurementsHash_0.BYTES_PER_ELEMENT === 1 && measurementsHash_0.length === 32)) {
          __compactRuntime.typeError('submitTask',
                                     'argument 12 (argument 13 as invoked from Typescript)',
                                     'pipeline2.compact line 1111 char 1',
                                     'Bytes<32>',
                                     measurementsHash_0)
        }
        if (!(rand_0.buffer instanceof ArrayBuffer && rand_0.BYTES_PER_ELEMENT === 1 && rand_0.length === 32)) {
          __compactRuntime.typeError('submitTask',
                                     'argument 13 (argument 14 as invoked from Typescript)',
                                     'pipeline2.compact line 1111 char 1',
                                     'Bytes<32>',
                                     rand_0)
        }
        const context = { ...contextOrig_0, gasCost: __compactRuntime.emptyRunningCost() };
        const partialProofData = {
          input: {
            value: _descriptor_4.toValue(pubKeyX_0).concat(_descriptor_4.toValue(pubKeyY_0).concat(_descriptor_4.toValue(sigRx_0).concat(_descriptor_4.toValue(sigRy_0).concat(_descriptor_4.toValue(sigS_0).concat(_descriptor_1.toValue(nonce_0).concat(_descriptor_0.toValue(taskId_0).concat(_descriptor_0.toValue(segmentId_0).concat(_descriptor_1.toValue(timestamp_0).concat(_descriptor_2.toValue(status_0).concat(_descriptor_0.toValue(reportHash_0).concat(_descriptor_0.toValue(measurementsHash_0).concat(_descriptor_0.toValue(rand_0))))))))))))),
            alignment: _descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_1.alignment().concat(_descriptor_0.alignment().concat(_descriptor_0.alignment().concat(_descriptor_1.alignment().concat(_descriptor_2.alignment().concat(_descriptor_0.alignment().concat(_descriptor_0.alignment().concat(_descriptor_0.alignment()))))))))))))
          },
          output: undefined,
          publicTranscript: [],
          privateTranscriptOutputs: []
        };
        const result_0 = this._submitTask_0(context,
                                            partialProofData,
                                            pubKeyX_0,
                                            pubKeyY_0,
                                            sigRx_0,
                                            sigRy_0,
                                            sigS_0,
                                            nonce_0,
                                            taskId_0,
                                            segmentId_0,
                                            timestamp_0,
                                            status_0,
                                            reportHash_0,
                                            measurementsHash_0,
                                            rand_0);
        partialProofData.output = { value: _descriptor_5.toValue(result_0), alignment: _descriptor_5.alignment() };
        return { result: result_0, context: context, proofData: partialProofData, gasCost: context.gasCost };
      },
      getTaskStatus: (...args_1) => {
        if (args_1.length !== 2) {
          throw new __compactRuntime.CompactError(`getTaskStatus: expected 2 arguments (as invoked from Typescript), received ${args_1.length}`);
        }
        const contextOrig_0 = args_1[0];
        const taskId_0 = args_1[1];
        if (!(typeof(contextOrig_0) === 'object' && contextOrig_0.currentQueryContext != undefined)) {
          __compactRuntime.typeError('getTaskStatus',
                                     'argument 1 (as invoked from Typescript)',
                                     'pipeline2.compact line 1203 char 1',
                                     'CircuitContext',
                                     contextOrig_0)
        }
        if (!(taskId_0.buffer instanceof ArrayBuffer && taskId_0.BYTES_PER_ELEMENT === 1 && taskId_0.length === 32)) {
          __compactRuntime.typeError('getTaskStatus',
                                     'argument 1 (argument 2 as invoked from Typescript)',
                                     'pipeline2.compact line 1203 char 1',
                                     'Bytes<32>',
                                     taskId_0)
        }
        const context = { ...contextOrig_0, gasCost: __compactRuntime.emptyRunningCost() };
        const partialProofData = {
          input: {
            value: _descriptor_0.toValue(taskId_0),
            alignment: _descriptor_0.alignment()
          },
          output: undefined,
          publicTranscript: [],
          privateTranscriptOutputs: []
        };
        const result_0 = this._getTaskStatus_0(context,
                                               partialProofData,
                                               taskId_0);
        partialProofData.output = { value: _descriptor_0.toValue(result_0), alignment: _descriptor_0.alignment() };
        return { result: result_0, context: context, proofData: partialProofData, gasCost: context.gasCost };
      },
      discloseTaskDetails: (...args_1) => {
        if (args_1.length !== 9) {
          throw new __compactRuntime.CompactError(`discloseTaskDetails: expected 9 arguments (as invoked from Typescript), received ${args_1.length}`);
        }
        const contextOrig_0 = args_1[0];
        const pubKeyX_0 = args_1[1];
        const pubKeyY_0 = args_1[2];
        const sigRx_0 = args_1[3];
        const sigRy_0 = args_1[4];
        const sigS_0 = args_1[5];
        const nonce_0 = args_1[6];
        const taskId_0 = args_1[7];
        const field_0 = args_1[8];
        if (!(typeof(contextOrig_0) === 'object' && contextOrig_0.currentQueryContext != undefined)) {
          __compactRuntime.typeError('discloseTaskDetails',
                                     'argument 1 (as invoked from Typescript)',
                                     'pipeline2.compact line 1221 char 1',
                                     'CircuitContext',
                                     contextOrig_0)
        }
        if (!(typeof(pubKeyX_0) === 'bigint' && pubKeyX_0 >= 0 && pubKeyX_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('discloseTaskDetails',
                                     'argument 1 (argument 2 as invoked from Typescript)',
                                     'pipeline2.compact line 1221 char 1',
                                     'Field',
                                     pubKeyX_0)
        }
        if (!(typeof(pubKeyY_0) === 'bigint' && pubKeyY_0 >= 0 && pubKeyY_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('discloseTaskDetails',
                                     'argument 2 (argument 3 as invoked from Typescript)',
                                     'pipeline2.compact line 1221 char 1',
                                     'Field',
                                     pubKeyY_0)
        }
        if (!(typeof(sigRx_0) === 'bigint' && sigRx_0 >= 0 && sigRx_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('discloseTaskDetails',
                                     'argument 3 (argument 4 as invoked from Typescript)',
                                     'pipeline2.compact line 1221 char 1',
                                     'Field',
                                     sigRx_0)
        }
        if (!(typeof(sigRy_0) === 'bigint' && sigRy_0 >= 0 && sigRy_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('discloseTaskDetails',
                                     'argument 4 (argument 5 as invoked from Typescript)',
                                     'pipeline2.compact line 1221 char 1',
                                     'Field',
                                     sigRy_0)
        }
        if (!(typeof(sigS_0) === 'bigint' && sigS_0 >= 0 && sigS_0 <= __compactRuntime.MAX_FIELD)) {
          __compactRuntime.typeError('discloseTaskDetails',
                                     'argument 5 (argument 6 as invoked from Typescript)',
                                     'pipeline2.compact line 1221 char 1',
                                     'Field',
                                     sigS_0)
        }
        if (!(typeof(nonce_0) === 'bigint' && nonce_0 >= 0n && nonce_0 <= 18446744073709551615n)) {
          __compactRuntime.typeError('discloseTaskDetails',
                                     'argument 6 (argument 7 as invoked from Typescript)',
                                     'pipeline2.compact line 1221 char 1',
                                     'Uint<0..18446744073709551616>',
                                     nonce_0)
        }
        if (!(taskId_0.buffer instanceof ArrayBuffer && taskId_0.BYTES_PER_ELEMENT === 1 && taskId_0.length === 32)) {
          __compactRuntime.typeError('discloseTaskDetails',
                                     'argument 7 (argument 8 as invoked from Typescript)',
                                     'pipeline2.compact line 1221 char 1',
                                     'Bytes<32>',
                                     taskId_0)
        }
        if (!(typeof(field_0) === 'number' && field_0 >= 0 && field_0 <= 2)) {
          __compactRuntime.typeError('discloseTaskDetails',
                                     'argument 8 (argument 9 as invoked from Typescript)',
                                     'pipeline2.compact line 1221 char 1',
                                     'Enum<DisclosureField, REPORT_HASH, MEASUREMENTS, ALL>',
                                     field_0)
        }
        const context = { ...contextOrig_0, gasCost: __compactRuntime.emptyRunningCost() };
        const partialProofData = {
          input: {
            value: _descriptor_4.toValue(pubKeyX_0).concat(_descriptor_4.toValue(pubKeyY_0).concat(_descriptor_4.toValue(sigRx_0).concat(_descriptor_4.toValue(sigRy_0).concat(_descriptor_4.toValue(sigS_0).concat(_descriptor_1.toValue(nonce_0).concat(_descriptor_0.toValue(taskId_0).concat(_descriptor_7.toValue(field_0)))))))),
            alignment: _descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_4.alignment().concat(_descriptor_1.alignment().concat(_descriptor_0.alignment().concat(_descriptor_7.alignment())))))))
          },
          output: undefined,
          publicTranscript: [],
          privateTranscriptOutputs: []
        };
        const result_0 = this._discloseTaskDetails_0(context,
                                                     partialProofData,
                                                     pubKeyX_0,
                                                     pubKeyY_0,
                                                     sigRx_0,
                                                     sigRy_0,
                                                     sigS_0,
                                                     nonce_0,
                                                     taskId_0,
                                                     field_0);
        partialProofData.output = { value: _descriptor_0.toValue(result_0), alignment: _descriptor_0.alignment() };
        return { result: result_0, context: context, proofData: partialProofData, gasCost: context.gasCost };
      },
      deriveKeyIdPure(context, ...args_1) {
        return { result: pureCircuits.deriveKeyIdPure(...args_1), context };
      },
      computeChallengePure(context, ...args_1) {
        return { result: pureCircuits.computeChallengePure(...args_1), context };
      },
      onboardDigestPure(context, ...args_1) {
        return { result: pureCircuits.onboardDigestPure(...args_1), context };
      },
      jubjubDPure(context, ...args_1) {
        return { result: pureCircuits.jubjubDPure(...args_1), context };
      },
      addContractorDigestPure(context, ...args_1) {
        return { result: pureCircuits.addContractorDigestPure(...args_1), context };
      },
      submitTaskDigestPure(context, ...args_1) {
        return { result: pureCircuits.submitTaskDigestPure(...args_1), context };
      },
      discloseDigestPure(context, ...args_1) {
        return { result: pureCircuits.discloseDigestPure(...args_1), context };
      },
      setIdentityStatusDigestPure(context, ...args_1) {
        return { result: pureCircuits.setIdentityStatusDigestPure(...args_1), context };
      },
      proposeOnboardDigestPure(context, ...args_1) {
        return { result: pureCircuits.proposeOnboardDigestPure(...args_1), context };
      },
      approvePendingOnboardDigestPure(context, ...args_1) {
        return { result: pureCircuits.approvePendingOnboardDigestPure(...args_1), context };
      },
      setMemberAccessDigestPure(context, ...args_1) {
        return { result: pureCircuits.setMemberAccessDigestPure(...args_1), context };
      },
      setProjectInfoDigestPure(context, ...args_1) {
        return { result: pureCircuits.setProjectInfoDigestPure(...args_1), context };
      },
      accessLevelMeetsPure(context, ...args_1) {
        return { result: pureCircuits.accessLevelMeetsPure(...args_1), context };
      },
      submitTaskCommitmentPure(context, ...args_1) {
        return { result: pureCircuits.submitTaskCommitmentPure(...args_1), context };
      },
      memberAccessCommitmentPure(context, ...args_1) {
        return { result: pureCircuits.memberAccessCommitmentPure(...args_1), context };
      },
      projectInfoCommitmentPure(context, ...args_1) {
        return { result: pureCircuits.projectInfoCommitmentPure(...args_1), context };
      }
    };
    this.impureCircuits = {
      bootstrapAdmin: this.circuits.bootstrapAdmin,
      onboardUser: this.circuits.onboardUser,
      addContractor: this.circuits.addContractor,
      setIdentityStatus: this.circuits.setIdentityStatus,
      proposeOnboard: this.circuits.proposeOnboard,
      approvePendingOnboard: this.circuits.approvePendingOnboard,
      setMemberAccess: this.circuits.setMemberAccess,
      setProjectInfo: this.circuits.setProjectInfo,
      submitTask: this.circuits.submitTask,
      getTaskStatus: this.circuits.getTaskStatus,
      discloseTaskDetails: this.circuits.discloseTaskDetails
    };
    this.provableCircuits = {
      bootstrapAdmin: this.circuits.bootstrapAdmin,
      onboardUser: this.circuits.onboardUser,
      addContractor: this.circuits.addContractor,
      setIdentityStatus: this.circuits.setIdentityStatus,
      proposeOnboard: this.circuits.proposeOnboard,
      approvePendingOnboard: this.circuits.approvePendingOnboard,
      setMemberAccess: this.circuits.setMemberAccess,
      setProjectInfo: this.circuits.setProjectInfo,
      submitTask: this.circuits.submitTask,
      getTaskStatus: this.circuits.getTaskStatus,
      discloseTaskDetails: this.circuits.discloseTaskDetails
    };
  }
  initialState(...args_0) {
    if (args_0.length !== 1) {
      throw new __compactRuntime.CompactError(`Contract state constructor: expected 1 argument (as invoked from Typescript), received ${args_0.length}`);
    }
    const constructorContext_0 = args_0[0];
    if (typeof(constructorContext_0) !== 'object') {
      throw new __compactRuntime.CompactError(`Contract state constructor: expected 'constructorContext' in argument 1 (as invoked from Typescript) to be an object`);
    }
    if (!('initialZswapLocalState' in constructorContext_0)) {
      throw new __compactRuntime.CompactError(`Contract state constructor: expected 'initialZswapLocalState' in argument 1 (as invoked from Typescript)`);
    }
    if (typeof(constructorContext_0.initialZswapLocalState) !== 'object') {
      throw new __compactRuntime.CompactError(`Contract state constructor: expected 'initialZswapLocalState' in argument 1 (as invoked from Typescript) to be an object`);
    }
    const state_0 = new __compactRuntime.ContractState();
    let stateValue_0 = __compactRuntime.StateValue.newArray();
    stateValue_0 = stateValue_0.arrayPush(__compactRuntime.StateValue.newNull());
    stateValue_0 = stateValue_0.arrayPush(__compactRuntime.StateValue.newNull());
    stateValue_0 = stateValue_0.arrayPush(__compactRuntime.StateValue.newNull());
    stateValue_0 = stateValue_0.arrayPush(__compactRuntime.StateValue.newNull());
    stateValue_0 = stateValue_0.arrayPush(__compactRuntime.StateValue.newNull());
    stateValue_0 = stateValue_0.arrayPush(__compactRuntime.StateValue.newNull());
    stateValue_0 = stateValue_0.arrayPush(__compactRuntime.StateValue.newNull());
    stateValue_0 = stateValue_0.arrayPush(__compactRuntime.StateValue.newNull());
    stateValue_0 = stateValue_0.arrayPush(__compactRuntime.StateValue.newNull());
    stateValue_0 = stateValue_0.arrayPush(__compactRuntime.StateValue.newNull());
    stateValue_0 = stateValue_0.arrayPush(__compactRuntime.StateValue.newNull());
    stateValue_0 = stateValue_0.arrayPush(__compactRuntime.StateValue.newNull());
    stateValue_0 = stateValue_0.arrayPush(__compactRuntime.StateValue.newNull());
    state_0.data = new __compactRuntime.ChargedState(stateValue_0);
    state_0.setOperation('bootstrapAdmin', new __compactRuntime.ContractOperation());
    state_0.setOperation('onboardUser', new __compactRuntime.ContractOperation());
    state_0.setOperation('addContractor', new __compactRuntime.ContractOperation());
    state_0.setOperation('setIdentityStatus', new __compactRuntime.ContractOperation());
    state_0.setOperation('proposeOnboard', new __compactRuntime.ContractOperation());
    state_0.setOperation('approvePendingOnboard', new __compactRuntime.ContractOperation());
    state_0.setOperation('setMemberAccess', new __compactRuntime.ContractOperation());
    state_0.setOperation('setProjectInfo', new __compactRuntime.ContractOperation());
    state_0.setOperation('submitTask', new __compactRuntime.ContractOperation());
    state_0.setOperation('getTaskStatus', new __compactRuntime.ContractOperation());
    state_0.setOperation('discloseTaskDetails', new __compactRuntime.ContractOperation());
    const context = __compactRuntime.createCircuitContext(__compactRuntime.dummyContractAddress(), constructorContext_0.initialZswapLocalState.coinPublicKey, state_0.data, constructorContext_0.initialPrivateState);
    const partialProofData = {
      input: { value: [], alignment: [] },
      output: undefined,
      publicTranscript: [],
      privateTranscriptOutputs: []
    };
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_10.toValue(0n),
                                                                                              alignment: _descriptor_10.alignment() }).encode() } },
                                       { push: { storage: true,
                                                 value: __compactRuntime.StateValue.newMap(
                                                          new __compactRuntime.StateMap()
                                                        ).encode() } },
                                       { ins: { cached: false, n: 1 } }]);
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_10.toValue(1n),
                                                                                              alignment: _descriptor_10.alignment() }).encode() } },
                                       { push: { storage: true,
                                                 value: __compactRuntime.StateValue.newMap(
                                                          new __compactRuntime.StateMap()
                                                        ).encode() } },
                                       { ins: { cached: false, n: 1 } }]);
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_10.toValue(2n),
                                                                                              alignment: _descriptor_10.alignment() }).encode() } },
                                       { push: { storage: true,
                                                 value: __compactRuntime.StateValue.newMap(
                                                          new __compactRuntime.StateMap()
                                                        ).encode() } },
                                       { ins: { cached: false, n: 1 } }]);
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_10.toValue(3n),
                                                                                              alignment: _descriptor_10.alignment() }).encode() } },
                                       { push: { storage: true,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_5.toValue(false),
                                                                                              alignment: _descriptor_5.alignment() }).encode() } },
                                       { ins: { cached: false, n: 1 } }]);
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_10.toValue(4n),
                                                                                              alignment: _descriptor_10.alignment() }).encode() } },
                                       { push: { storage: true,
                                                 value: __compactRuntime.StateValue.newMap(
                                                          new __compactRuntime.StateMap()
                                                        ).encode() } },
                                       { ins: { cached: false, n: 1 } }]);
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_10.toValue(5n),
                                                                                              alignment: _descriptor_10.alignment() }).encode() } },
                                       { push: { storage: true,
                                                 value: __compactRuntime.StateValue.newMap(
                                                          new __compactRuntime.StateMap()
                                                        ).encode() } },
                                       { ins: { cached: false, n: 1 } }]);
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_10.toValue(6n),
                                                                                              alignment: _descriptor_10.alignment() }).encode() } },
                                       { push: { storage: true,
                                                 value: __compactRuntime.StateValue.newMap(
                                                          new __compactRuntime.StateMap()
                                                        ).encode() } },
                                       { ins: { cached: false, n: 1 } }]);
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_10.toValue(7n),
                                                                                              alignment: _descriptor_10.alignment() }).encode() } },
                                       { push: { storage: true,
                                                 value: __compactRuntime.StateValue.newMap(
                                                          new __compactRuntime.StateMap()
                                                        ).encode() } },
                                       { ins: { cached: false, n: 1 } }]);
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_10.toValue(8n),
                                                                                              alignment: _descriptor_10.alignment() }).encode() } },
                                       { push: { storage: true,
                                                 value: __compactRuntime.StateValue.newMap(
                                                          new __compactRuntime.StateMap()
                                                        ).encode() } },
                                       { ins: { cached: false, n: 1 } }]);
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_10.toValue(9n),
                                                                                              alignment: _descriptor_10.alignment() }).encode() } },
                                       { push: { storage: true,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(new Uint8Array(32)),
                                                                                              alignment: _descriptor_0.alignment() }).encode() } },
                                       { ins: { cached: false, n: 1 } }]);
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_10.toValue(10n),
                                                                                              alignment: _descriptor_10.alignment() }).encode() } },
                                       { push: { storage: true,
                                                 value: __compactRuntime.StateValue.newMap(
                                                          new __compactRuntime.StateMap()
                                                        ).encode() } },
                                       { ins: { cached: false, n: 1 } }]);
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_10.toValue(11n),
                                                                                              alignment: _descriptor_10.alignment() }).encode() } },
                                       { push: { storage: true,
                                                 value: __compactRuntime.StateValue.newMap(
                                                          new __compactRuntime.StateMap()
                                                        ).encode() } },
                                       { ins: { cached: false, n: 1 } }]);
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_10.toValue(12n),
                                                                                              alignment: _descriptor_10.alignment() }).encode() } },
                                       { push: { storage: true,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_1.toValue(0n),
                                                                                              alignment: _descriptor_1.alignment() }).encode() } },
                                       { ins: { cached: false, n: 1 } }]);
    state_0.data = new __compactRuntime.ChargedState(context.currentQueryContext.state.state);
    return {
      currentContractState: state_0,
      currentPrivateState: context.currentPrivateState,
      currentZswapLocalState: context.currentZswapLocalState
    }
  }
  _transientHash_0(value_0) {
    const result_0 = __compactRuntime.transientHash(_descriptor_24, value_0);
    return result_0;
  }
  _transientHash_1(value_0) {
    const result_0 = __compactRuntime.transientHash(_descriptor_25, value_0);
    return result_0;
  }
  _transientHash_2(value_0) {
    const result_0 = __compactRuntime.transientHash(_descriptor_22, value_0);
    return result_0;
  }
  _transientHash_3(value_0) {
    const result_0 = __compactRuntime.transientHash(_descriptor_23, value_0);
    return result_0;
  }
  _transientHash_4(value_0) {
    const result_0 = __compactRuntime.transientHash(_descriptor_20, value_0);
    return result_0;
  }
  _transientHash_5(value_0) {
    const result_0 = __compactRuntime.transientHash(_descriptor_21, value_0);
    return result_0;
  }
  _transientHash_6(value_0) {
    const result_0 = __compactRuntime.transientHash(_descriptor_18, value_0);
    return result_0;
  }
  _transientHash_7(value_0) {
    const result_0 = __compactRuntime.transientHash(_descriptor_19, value_0);
    return result_0;
  }
  _transientHash_8(value_0) {
    const result_0 = __compactRuntime.transientHash(_descriptor_16, value_0);
    return result_0;
  }
  _transientHash_9(value_0) {
    const result_0 = __compactRuntime.transientHash(_descriptor_17, value_0);
    return result_0;
  }
  _persistentHash_0(value_0) {
    const result_0 = __compactRuntime.persistentHash(_descriptor_14, value_0);
    return result_0;
  }
  _persistentCommit_0(value_0, rand_0) {
    const result_0 = __compactRuntime.persistentCommit(_descriptor_15,
                                                       value_0,
                                                       rand_0);
    return result_0;
  }
  _persistentCommit_1(value_0, rand_0) {
    const result_0 = __compactRuntime.persistentCommit(_descriptor_12,
                                                       value_0,
                                                       rand_0);
    return result_0;
  }
  _persistentCommit_2(value_0, rand_0) {
    const result_0 = __compactRuntime.persistentCommit(_descriptor_13,
                                                       value_0,
                                                       rand_0);
    return result_0;
  }
  _ecAdd_0(a_0, b_0) {
    const result_0 = __compactRuntime.ecAdd(a_0, b_0);
    return result_0;
  }
  _ecMul_0(a_0, b_0) {
    const result_0 = __compactRuntime.ecMul(a_0, b_0);
    return result_0;
  }
  _ecMulGenerator_0(b_0) {
    const result_0 = __compactRuntime.ecMulGenerator(b_0);
    return result_0;
  }
  _constructJubjubPoint_0(x_0, y_0) {
    const result_0 = __compactRuntime.constructJubjubPoint(x_0, y_0);
    return result_0;
  }
  _hasRole_0(context, partialProofData, key_0, required_0) {
    const known_0 = _descriptor_5.fromValue(__compactRuntime.queryLedgerState(context,
                                                                              partialProofData,
                                                                              [
                                                                               { dup: { n: 0 } },
                                                                               { idx: { cached: false,
                                                                                        pushPath: false,
                                                                                        path: [
                                                                                               { tag: 'value',
                                                                                                 value: { value: _descriptor_10.toValue(0n),
                                                                                                          alignment: _descriptor_10.alignment() } }] } },
                                                                               { push: { storage: false,
                                                                                         value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(key_0),
                                                                                                                                      alignment: _descriptor_0.alignment() }).encode() } },
                                                                               'member',
                                                                               { popeq: { cached: true,
                                                                                          result: undefined } }]).value);
    if (known_0 !== true) {
      return false;
    } else {
      const active_0 = this._isActive_0(context, partialProofData, key_0);
      if (active_0 !== true) {
        return false;
      } else {
        const role_0 = _descriptor_6.fromValue(__compactRuntime.queryLedgerState(context,
                                                                                 partialProofData,
                                                                                 [
                                                                                  { dup: { n: 0 } },
                                                                                  { idx: { cached: false,
                                                                                           pushPath: false,
                                                                                           path: [
                                                                                                  { tag: 'value',
                                                                                                    value: { value: _descriptor_10.toValue(0n),
                                                                                                             alignment: _descriptor_10.alignment() } }] } },
                                                                                  { idx: { cached: false,
                                                                                           pushPath: false,
                                                                                           path: [
                                                                                                  { tag: 'value',
                                                                                                    value: { value: _descriptor_0.toValue(key_0),
                                                                                                             alignment: _descriptor_0.alignment() } }] } },
                                                                                  { popeq: { cached: false,
                                                                                             result: undefined } }]).value);
        return role_0 === required_0;
      }
    }
  }
  _isActive_0(context, partialProofData, key_0) {
    const known_0 = _descriptor_5.fromValue(__compactRuntime.queryLedgerState(context,
                                                                              partialProofData,
                                                                              [
                                                                               { dup: { n: 0 } },
                                                                               { idx: { cached: false,
                                                                                        pushPath: false,
                                                                                        path: [
                                                                                               { tag: 'value',
                                                                                                 value: { value: _descriptor_10.toValue(7n),
                                                                                                          alignment: _descriptor_10.alignment() } }] } },
                                                                               { push: { storage: false,
                                                                                         value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(key_0),
                                                                                                                                      alignment: _descriptor_0.alignment() }).encode() } },
                                                                               'member',
                                                                               { popeq: { cached: true,
                                                                                          result: undefined } }]).value);
    if (known_0 !== true) {
      return false;
    } else {
      return _descriptor_5.fromValue(__compactRuntime.queryLedgerState(context,
                                                                       partialProofData,
                                                                       [
                                                                        { dup: { n: 0 } },
                                                                        { idx: { cached: false,
                                                                                 pushPath: false,
                                                                                 path: [
                                                                                        { tag: 'value',
                                                                                          value: { value: _descriptor_10.toValue(7n),
                                                                                                   alignment: _descriptor_10.alignment() } }] } },
                                                                        { idx: { cached: false,
                                                                                 pushPath: false,
                                                                                 path: [
                                                                                        { tag: 'value',
                                                                                          value: { value: _descriptor_0.toValue(key_0),
                                                                                                   alignment: _descriptor_0.alignment() } }] } },
                                                                        { popeq: { cached: false,
                                                                                   result: undefined } }]).value);
    }
  }
  _deriveKeyId_0(pubKeyX_0, pubKeyY_0) {
    const pk_0 = { x: pubKeyX_0, y: pubKeyY_0 };
    return this._persistentHash_0(pk_0);
  }
  _computeChallenge_0(sigRx_0,
                      sigRy_0,
                      pubKeyX_0,
                      pubKeyY_0,
                      nonce_0,
                      payloadDigest_0)
  {
    const msg_0 = { sigRx: sigRx_0,
                    sigRy: sigRy_0,
                    pubKeyX: pubKeyX_0,
                    pubKeyY: pubKeyY_0,
                    nonce: nonce_0,
                    payloadDigest: payloadDigest_0 };
    return this._transientHash_0(msg_0);
  }
  _jubjubD_0() {
    return 19257038036680949359750312669786877991949435402254120286184196891950884077233n;
  }
  _isOnCurveJubjub_0(x_0, y_0) {
    const x2_0 = __compactRuntime.mulField(x_0, x_0);
    const y2_0 = __compactRuntime.mulField(y_0, y_0);
    const lhs_0 = __compactRuntime.subField(y2_0, x2_0);
    const rhs_0 = __compactRuntime.addField(1n,
                                            __compactRuntime.mulField(this._jubjubD_0(),
                                                                      __compactRuntime.mulField(x2_0,
                                                                                                y2_0)));
    return lhs_0 === rhs_0;
  }
  _isCorrectSubgroupJubjub_0(x_0, y_0) {
    const pt_0 = this._constructJubjubPoint_0(x_0, y_0);
    const eightP_0 = this._ecMul_0(pt_0, 8n);
    const identity_0 = this._constructJubjubPoint_0(0n, 1n);
    return !this._equal_0(eightP_0, identity_0);
  }
  _isValidJubjubPoint_0(x_0, y_0) {
    return this._isOnCurveJubjub_0(x_0, y_0)
           &&
           this._isCorrectSubgroupJubjub_0(x_0, y_0);
  }
  _verifySchnorrEq_0(pubKeyX_0, pubKeyY_0, sigRx_0, sigRy_0, sigS_0, c_0) {
    __compactRuntime.assert(pubKeyX_0 !== 0n || pubKeyY_0 !== 1n,
                            'Invalid public key: identity element');
    __compactRuntime.assert(this._isValidJubjubPoint_0(pubKeyX_0, pubKeyY_0),
                            'Invalid public key: not a valid Jubjub point');
    __compactRuntime.assert(this._isValidJubjubPoint_0(sigRx_0, sigRy_0),
                            'Invalid public key: signature R is not a valid Jubjub point');
    const pk_0 = this._constructJubjubPoint_0(pubKeyX_0, pubKeyY_0);
    const r_0 = this._constructJubjubPoint_0(sigRx_0, sigRy_0);
    const lhs_0 = this._ecMulGenerator_0(sigS_0);
    const rhs_0 = this._ecAdd_0(r_0, this._ecMul_0(pk_0, c_0));
    return this._equal_1(lhs_0, rhs_0);
  }
  _verifySignedCaller_0(context,
                        partialProofData,
                        pubKeyX_0,
                        pubKeyY_0,
                        sigRx_0,
                        sigRy_0,
                        sigS_0,
                        nonce_0,
                        payloadDigest_0)
  {
    const c_0 = this._computeChallenge_0(sigRx_0,
                                         sigRy_0,
                                         pubKeyX_0,
                                         pubKeyY_0,
                                         nonce_0,
                                         payloadDigest_0);
    __compactRuntime.assert(this._verifySchnorrEq_0(pubKeyX_0,
                                                    pubKeyY_0,
                                                    sigRx_0,
                                                    sigRy_0,
                                                    sigS_0,
                                                    c_0),
                            'Invalid signature');
    const keyId_0 = this._deriveKeyId_0(pubKeyX_0, pubKeyY_0);
    const hasPriorNonce_0 = _descriptor_5.fromValue(__compactRuntime.queryLedgerState(context,
                                                                                      partialProofData,
                                                                                      [
                                                                                       { dup: { n: 0 } },
                                                                                       { idx: { cached: false,
                                                                                                pushPath: false,
                                                                                                path: [
                                                                                                       { tag: 'value',
                                                                                                         value: { value: _descriptor_10.toValue(4n),
                                                                                                                  alignment: _descriptor_10.alignment() } }] } },
                                                                                       { push: { storage: false,
                                                                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(keyId_0),
                                                                                                                                              alignment: _descriptor_0.alignment() }).encode() } },
                                                                                       'member',
                                                                                       { popeq: { cached: true,
                                                                                                  result: undefined } }]).value);
    if (hasPriorNonce_0) {
      const lastNonce_0 = _descriptor_1.fromValue(__compactRuntime.queryLedgerState(context,
                                                                                    partialProofData,
                                                                                    [
                                                                                     { dup: { n: 0 } },
                                                                                     { idx: { cached: false,
                                                                                              pushPath: false,
                                                                                              path: [
                                                                                                     { tag: 'value',
                                                                                                       value: { value: _descriptor_10.toValue(4n),
                                                                                                                alignment: _descriptor_10.alignment() } }] } },
                                                                                     { idx: { cached: false,
                                                                                              pushPath: false,
                                                                                              path: [
                                                                                                     { tag: 'value',
                                                                                                       value: { value: _descriptor_0.toValue(keyId_0),
                                                                                                                alignment: _descriptor_0.alignment() } }] } },
                                                                                     { popeq: { cached: false,
                                                                                                result: undefined } }]).value);
      let t_0;
      __compactRuntime.assert((t_0 = nonce_0, t_0 > lastNonce_0),
                              'Replay: nonce must increase');
    }
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { idx: { cached: false,
                                                pushPath: true,
                                                path: [
                                                       { tag: 'value',
                                                         value: { value: _descriptor_10.toValue(4n),
                                                                  alignment: _descriptor_10.alignment() } }] } },
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(keyId_0),
                                                                                              alignment: _descriptor_0.alignment() }).encode() } },
                                       { push: { storage: true,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_1.toValue(nonce_0),
                                                                                              alignment: _descriptor_1.alignment() }).encode() } },
                                       { ins: { cached: false, n: 1 } },
                                       { ins: { cached: true, n: 1 } }]);
    return keyId_0;
  }
  _onboardDigest_0(newUserPubKeyX_0, newUserPubKeyY_0, newRole_0) {
    return this._transientHash_1([newUserPubKeyX_0, newUserPubKeyY_0, newRole_0]);
  }
  _addContractorDigest_0(vendorPubKeyX_0, vendorPubKeyY_0) {
    return this._transientHash_2([vendorPubKeyX_0, vendorPubKeyY_0]);
  }
  _proposeOnboardDigest_0(newUserPubKeyX_0, newUserPubKeyY_0, requestedRole_0) {
    const payload_0 = { tag: 1012n,
                        newUserPubKeyX: newUserPubKeyX_0,
                        newUserPubKeyY: newUserPubKeyY_0,
                        requestedRole: requestedRole_0 };
    return this._transientHash_6(payload_0);
  }
  _approvePendingOnboardDigest_0(targetKeyId_0) {
    const payload_0 = { targetKeyId: targetKeyId_0 };
    return this._transientHash_7(payload_0);
  }
  _submitTaskDigest_0(taskId_0,
                      segmentId_0,
                      timestamp_0,
                      status_0,
                      reportHash_0,
                      measurementsHash_0,
                      rand_0)
  {
    const payload_0 = { taskId: taskId_0,
                        segmentId: segmentId_0,
                        timestamp: timestamp_0,
                        status: status_0,
                        reportHash: reportHash_0,
                        measurementsHash: measurementsHash_0,
                        rand: rand_0 };
    return this._transientHash_3(payload_0);
  }
  _discloseDigest_0(taskId_0, field_0) {
    const payload_0 = { taskId: taskId_0, field: field_0 };
    return this._transientHash_4(payload_0);
  }
  _setIdentityStatusDigest_0(targetKeyId_0, active_0) {
    const payload_0 = { targetKeyId: targetKeyId_0, active: active_0 };
    return this._transientHash_5(payload_0);
  }
  _setMemberAccessDigest_0(targetKeyId_0, level_0, rand_0) {
    const payload_0 = { tag: 2101n,
                        targetKeyId: targetKeyId_0,
                        level: level_0,
                        rand: rand_0 };
    return this._transientHash_8(payload_0);
  }
  _setProjectInfoDigest_0(nameHash_0, descriptionHash_0, scopeHash_0, rand_0) {
    const payload_0 = { tag: 2102n,
                        nameHash: nameHash_0,
                        descriptionHash: descriptionHash_0,
                        scopeHash: scopeHash_0,
                        rand: rand_0 };
    return this._transientHash_9(payload_0);
  }
  _accessLevelRank_0(level_0) {
    return level_0 === 0 ? 0n : level_0 === 1 ? 1n : 2n;
  }
  _bootstrapAdmin_0(context,
                    partialProofData,
                    pubKeyX_0,
                    pubKeyY_0,
                    sigRx_0,
                    sigRy_0,
                    sigS_0,
                    nonce_0)
  {
    const keyId_0 = this._verifySignedCaller_0(context,
                                               partialProofData,
                                               pubKeyX_0,
                                               pubKeyY_0,
                                               sigRx_0,
                                               sigRy_0,
                                               sigS_0,
                                               nonce_0,
                                               0n);
    __compactRuntime.assert(!_descriptor_5.fromValue(__compactRuntime.queryLedgerState(context,
                                                                                       partialProofData,
                                                                                       [
                                                                                        { dup: { n: 0 } },
                                                                                        { idx: { cached: false,
                                                                                                 pushPath: false,
                                                                                                 path: [
                                                                                                        { tag: 'value',
                                                                                                          value: { value: _descriptor_10.toValue(3n),
                                                                                                                   alignment: _descriptor_10.alignment() } }] } },
                                                                                        { popeq: { cached: false,
                                                                                                   result: undefined } }]).value),
                            'Admin already bootstrapped');
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { idx: { cached: false,
                                                pushPath: true,
                                                path: [
                                                       { tag: 'value',
                                                         value: { value: _descriptor_10.toValue(0n),
                                                                  alignment: _descriptor_10.alignment() } }] } },
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(keyId_0),
                                                                                              alignment: _descriptor_0.alignment() }).encode() } },
                                       { push: { storage: true,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_6.toValue(2),
                                                                                              alignment: _descriptor_6.alignment() }).encode() } },
                                       { ins: { cached: false, n: 1 } },
                                       { ins: { cached: true, n: 1 } }]);
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { idx: { cached: false,
                                                pushPath: true,
                                                path: [
                                                       { tag: 'value',
                                                         value: { value: _descriptor_10.toValue(7n),
                                                                  alignment: _descriptor_10.alignment() } }] } },
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(keyId_0),
                                                                                              alignment: _descriptor_0.alignment() }).encode() } },
                                       { push: { storage: true,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_5.toValue(true),
                                                                                              alignment: _descriptor_5.alignment() }).encode() } },
                                       { ins: { cached: false, n: 1 } },
                                       { ins: { cached: true, n: 1 } }]);
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_10.toValue(3n),
                                                                                              alignment: _descriptor_10.alignment() }).encode() } },
                                       { push: { storage: true,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_5.toValue(true),
                                                                                              alignment: _descriptor_5.alignment() }).encode() } },
                                       { ins: { cached: false, n: 1 } }]);
    return [];
  }
  _onboardUser_0(context,
                 partialProofData,
                 pubKeyX_0,
                 pubKeyY_0,
                 sigRx_0,
                 sigRy_0,
                 sigS_0,
                 nonce_0,
                 newUserPubKeyX_0,
                 newUserPubKeyY_0,
                 newRole_0)
  {
    const payloadDigest_0 = this._onboardDigest_0(newUserPubKeyX_0,
                                                  newUserPubKeyY_0,
                                                  newRole_0);
    const callerKey_0 = this._verifySignedCaller_0(context,
                                                   partialProofData,
                                                   pubKeyX_0,
                                                   pubKeyY_0,
                                                   sigRx_0,
                                                   sigRy_0,
                                                   sigS_0,
                                                   nonce_0,
                                                   payloadDigest_0);
    __compactRuntime.assert(this._hasRole_0(context,
                                            partialProofData,
                                            callerKey_0,
                                            2),
                            'Only Admins can onboard');
    __compactRuntime.assert(this._isValidJubjubPoint_0(newUserPubKeyX_0,
                                                       newUserPubKeyY_0),
                            'Invalid public key: new user key is not a valid Jubjub point');
    const newUserKey_0 = this._deriveKeyId_0(newUserPubKeyX_0, newUserPubKeyY_0);
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { idx: { cached: false,
                                                pushPath: true,
                                                path: [
                                                       { tag: 'value',
                                                         value: { value: _descriptor_10.toValue(0n),
                                                                  alignment: _descriptor_10.alignment() } }] } },
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(newUserKey_0),
                                                                                              alignment: _descriptor_0.alignment() }).encode() } },
                                       { push: { storage: true,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_6.toValue(newRole_0),
                                                                                              alignment: _descriptor_6.alignment() }).encode() } },
                                       { ins: { cached: false, n: 1 } },
                                       { ins: { cached: true, n: 1 } }]);
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { idx: { cached: false,
                                                pushPath: true,
                                                path: [
                                                       { tag: 'value',
                                                         value: { value: _descriptor_10.toValue(7n),
                                                                  alignment: _descriptor_10.alignment() } }] } },
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(newUserKey_0),
                                                                                              alignment: _descriptor_0.alignment() }).encode() } },
                                       { push: { storage: true,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_5.toValue(true),
                                                                                              alignment: _descriptor_5.alignment() }).encode() } },
                                       { ins: { cached: false, n: 1 } },
                                       { ins: { cached: true, n: 1 } }]);
    return [];
  }
  _addContractor_0(context,
                   partialProofData,
                   pubKeyX_0,
                   pubKeyY_0,
                   sigRx_0,
                   sigRy_0,
                   sigS_0,
                   nonce_0,
                   vendorPubKeyX_0,
                   vendorPubKeyY_0)
  {
    const payloadDigest_0 = this._addContractorDigest_0(vendorPubKeyX_0,
                                                        vendorPubKeyY_0);
    const callerKey_0 = this._verifySignedCaller_0(context,
                                                   partialProofData,
                                                   pubKeyX_0,
                                                   pubKeyY_0,
                                                   sigRx_0,
                                                   sigRy_0,
                                                   sigS_0,
                                                   nonce_0,
                                                   payloadDigest_0);
    __compactRuntime.assert(this._hasRole_0(context,
                                            partialProofData,
                                            callerKey_0,
                                            2),
                            'Only Admins can add contractors');
    __compactRuntime.assert(this._isValidJubjubPoint_0(vendorPubKeyX_0,
                                                       vendorPubKeyY_0),
                            'Invalid public key: vendor key is not a valid Jubjub point');
    const vendorKey_0 = this._deriveKeyId_0(vendorPubKeyX_0, vendorPubKeyY_0);
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { idx: { cached: false,
                                                pushPath: true,
                                                path: [
                                                       { tag: 'value',
                                                         value: { value: _descriptor_10.toValue(2n),
                                                                  alignment: _descriptor_10.alignment() } }] } },
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(vendorKey_0),
                                                                                              alignment: _descriptor_0.alignment() }).encode() } },
                                       { push: { storage: true,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_5.toValue(true),
                                                                                              alignment: _descriptor_5.alignment() }).encode() } },
                                       { ins: { cached: false, n: 1 } },
                                       { ins: { cached: true, n: 1 } }]);
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { idx: { cached: false,
                                                pushPath: true,
                                                path: [
                                                       { tag: 'value',
                                                         value: { value: _descriptor_10.toValue(7n),
                                                                  alignment: _descriptor_10.alignment() } }] } },
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(vendorKey_0),
                                                                                              alignment: _descriptor_0.alignment() }).encode() } },
                                       { push: { storage: true,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_5.toValue(true),
                                                                                              alignment: _descriptor_5.alignment() }).encode() } },
                                       { ins: { cached: false, n: 1 } },
                                       { ins: { cached: true, n: 1 } }]);
    return [];
  }
  _setIdentityStatus_0(context,
                       partialProofData,
                       pubKeyX_0,
                       pubKeyY_0,
                       sigRx_0,
                       sigRy_0,
                       sigS_0,
                       nonce_0,
                       targetKeyId_0,
                       active_0)
  {
    const payloadDigest_0 = this._setIdentityStatusDigest_0(targetKeyId_0,
                                                            active_0);
    const callerKey_0 = this._verifySignedCaller_0(context,
                                                   partialProofData,
                                                   pubKeyX_0,
                                                   pubKeyY_0,
                                                   sigRx_0,
                                                   sigRy_0,
                                                   sigS_0,
                                                   nonce_0,
                                                   payloadDigest_0);
    __compactRuntime.assert(this._hasRole_0(context,
                                            partialProofData,
                                            callerKey_0,
                                            2),
                            'Only Admins can set identity status');
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { idx: { cached: false,
                                                pushPath: true,
                                                path: [
                                                       { tag: 'value',
                                                         value: { value: _descriptor_10.toValue(7n),
                                                                  alignment: _descriptor_10.alignment() } }] } },
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(targetKeyId_0),
                                                                                              alignment: _descriptor_0.alignment() }).encode() } },
                                       { push: { storage: true,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_5.toValue(active_0),
                                                                                              alignment: _descriptor_5.alignment() }).encode() } },
                                       { ins: { cached: false, n: 1 } },
                                       { ins: { cached: true, n: 1 } }]);
    return [];
  }
  _proposeOnboard_0(context,
                    partialProofData,
                    pubKeyX_0,
                    pubKeyY_0,
                    sigRx_0,
                    sigRy_0,
                    sigS_0,
                    nonce_0,
                    newUserPubKeyX_0,
                    newUserPubKeyY_0,
                    requestedRole_0)
  {
    const payloadDigest_0 = this._proposeOnboardDigest_0(newUserPubKeyX_0,
                                                         newUserPubKeyY_0,
                                                         requestedRole_0);
    const callerKey_0 = this._verifySignedCaller_0(context,
                                                   partialProofData,
                                                   pubKeyX_0,
                                                   pubKeyY_0,
                                                   sigRx_0,
                                                   sigRy_0,
                                                   sigS_0,
                                                   nonce_0,
                                                   payloadDigest_0);
    __compactRuntime.assert(this._hasRole_0(context,
                                            partialProofData,
                                            callerKey_0,
                                            3),
                            'Only HR can propose onboarding');
    __compactRuntime.assert(this._isValidJubjubPoint_0(newUserPubKeyX_0,
                                                       newUserPubKeyY_0),
                            'Invalid public key: new user key is not a valid Jubjub point');
    const newUserKey_0 = this._deriveKeyId_0(newUserPubKeyX_0, newUserPubKeyY_0);
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { idx: { cached: false,
                                                pushPath: true,
                                                path: [
                                                       { tag: 'value',
                                                         value: { value: _descriptor_10.toValue(8n),
                                                                  alignment: _descriptor_10.alignment() } }] } },
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(newUserKey_0),
                                                                                              alignment: _descriptor_0.alignment() }).encode() } },
                                       { push: { storage: true,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_6.toValue(requestedRole_0),
                                                                                              alignment: _descriptor_6.alignment() }).encode() } },
                                       { ins: { cached: false, n: 1 } },
                                       { ins: { cached: true, n: 1 } }]);
    return [];
  }
  _approvePendingOnboard_0(context,
                           partialProofData,
                           pubKeyX_0,
                           pubKeyY_0,
                           sigRx_0,
                           sigRy_0,
                           sigS_0,
                           nonce_0,
                           targetKeyId_0)
  {
    const payloadDigest_0 = this._approvePendingOnboardDigest_0(targetKeyId_0);
    const callerKey_0 = this._verifySignedCaller_0(context,
                                                   partialProofData,
                                                   pubKeyX_0,
                                                   pubKeyY_0,
                                                   sigRx_0,
                                                   sigRy_0,
                                                   sigS_0,
                                                   nonce_0,
                                                   payloadDigest_0);
    __compactRuntime.assert(this._hasRole_0(context,
                                            partialProofData,
                                            callerKey_0,
                                            2),
                            'Only Admins can approve pending onboarding');
    const isPending_0 = _descriptor_5.fromValue(__compactRuntime.queryLedgerState(context,
                                                                                  partialProofData,
                                                                                  [
                                                                                   { dup: { n: 0 } },
                                                                                   { idx: { cached: false,
                                                                                            pushPath: false,
                                                                                            path: [
                                                                                                   { tag: 'value',
                                                                                                     value: { value: _descriptor_10.toValue(8n),
                                                                                                              alignment: _descriptor_10.alignment() } }] } },
                                                                                   { push: { storage: false,
                                                                                             value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(targetKeyId_0),
                                                                                                                                          alignment: _descriptor_0.alignment() }).encode() } },
                                                                                   'member',
                                                                                   { popeq: { cached: true,
                                                                                              result: undefined } }]).value);
    __compactRuntime.assert(isPending_0,
                            'No pending onboarding request for this keyId');
    const role_0 = _descriptor_6.fromValue(__compactRuntime.queryLedgerState(context,
                                                                             partialProofData,
                                                                             [
                                                                              { dup: { n: 0 } },
                                                                              { idx: { cached: false,
                                                                                       pushPath: false,
                                                                                       path: [
                                                                                              { tag: 'value',
                                                                                                value: { value: _descriptor_10.toValue(8n),
                                                                                                         alignment: _descriptor_10.alignment() } }] } },
                                                                              { idx: { cached: false,
                                                                                       pushPath: false,
                                                                                       path: [
                                                                                              { tag: 'value',
                                                                                                value: { value: _descriptor_0.toValue(targetKeyId_0),
                                                                                                         alignment: _descriptor_0.alignment() } }] } },
                                                                              { popeq: { cached: false,
                                                                                         result: undefined } }]).value);
    if (role_0 === 0) {
      __compactRuntime.queryLedgerState(context,
                                        partialProofData,
                                        [
                                         { idx: { cached: false,
                                                  pushPath: true,
                                                  path: [
                                                         { tag: 'value',
                                                           value: { value: _descriptor_10.toValue(2n),
                                                                    alignment: _descriptor_10.alignment() } }] } },
                                         { push: { storage: false,
                                                   value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(targetKeyId_0),
                                                                                                alignment: _descriptor_0.alignment() }).encode() } },
                                         { push: { storage: true,
                                                   value: __compactRuntime.StateValue.newCell({ value: _descriptor_5.toValue(true),
                                                                                                alignment: _descriptor_5.alignment() }).encode() } },
                                         { ins: { cached: false, n: 1 } },
                                         { ins: { cached: true, n: 1 } }]);
    } else {
      __compactRuntime.queryLedgerState(context,
                                        partialProofData,
                                        [
                                         { idx: { cached: false,
                                                  pushPath: true,
                                                  path: [
                                                         { tag: 'value',
                                                           value: { value: _descriptor_10.toValue(0n),
                                                                    alignment: _descriptor_10.alignment() } }] } },
                                         { push: { storage: false,
                                                   value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(targetKeyId_0),
                                                                                                alignment: _descriptor_0.alignment() }).encode() } },
                                         { push: { storage: true,
                                                   value: __compactRuntime.StateValue.newCell({ value: _descriptor_6.toValue(role_0),
                                                                                                alignment: _descriptor_6.alignment() }).encode() } },
                                         { ins: { cached: false, n: 1 } },
                                         { ins: { cached: true, n: 1 } }]);
    }
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { idx: { cached: false,
                                                pushPath: true,
                                                path: [
                                                       { tag: 'value',
                                                         value: { value: _descriptor_10.toValue(7n),
                                                                  alignment: _descriptor_10.alignment() } }] } },
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(targetKeyId_0),
                                                                                              alignment: _descriptor_0.alignment() }).encode() } },
                                       { push: { storage: true,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_5.toValue(true),
                                                                                              alignment: _descriptor_5.alignment() }).encode() } },
                                       { ins: { cached: false, n: 1 } },
                                       { ins: { cached: true, n: 1 } }]);
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { idx: { cached: false,
                                                pushPath: true,
                                                path: [
                                                       { tag: 'value',
                                                         value: { value: _descriptor_10.toValue(8n),
                                                                  alignment: _descriptor_10.alignment() } }] } },
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(targetKeyId_0),
                                                                                              alignment: _descriptor_0.alignment() }).encode() } },
                                       { rem: { cached: false } },
                                       { ins: { cached: true, n: 1 } }]);
    return [];
  }
  _setMemberAccess_0(context,
                     partialProofData,
                     pubKeyX_0,
                     pubKeyY_0,
                     sigRx_0,
                     sigRy_0,
                     sigS_0,
                     nonce_0,
                     targetKeyId_0,
                     level_0,
                     rand_0)
  {
    const payloadDigest_0 = this._setMemberAccessDigest_0(targetKeyId_0,
                                                          level_0,
                                                          rand_0);
    const callerKey_0 = this._verifySignedCaller_0(context,
                                                   partialProofData,
                                                   pubKeyX_0,
                                                   pubKeyY_0,
                                                   sigRx_0,
                                                   sigRy_0,
                                                   sigS_0,
                                                   nonce_0,
                                                   payloadDigest_0);
    __compactRuntime.assert(this._hasRole_0(context,
                                            partialProofData,
                                            callerKey_0,
                                            2),
                            'Only Admins can set project member access');
    const value_0 = { level: level_0 };
    const commitment_0 = this._persistentCommit_1(value_0, rand_0);
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { idx: { cached: false,
                                                pushPath: true,
                                                path: [
                                                       { tag: 'value',
                                                         value: { value: _descriptor_10.toValue(10n),
                                                                  alignment: _descriptor_10.alignment() } }] } },
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(targetKeyId_0),
                                                                                              alignment: _descriptor_0.alignment() }).encode() } },
                                       { push: { storage: true,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(commitment_0),
                                                                                              alignment: _descriptor_0.alignment() }).encode() } },
                                       { ins: { cached: false, n: 1 } },
                                       { ins: { cached: true, n: 1 } }]);
    const tmp_0 = 1n;
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { idx: { cached: false,
                                                pushPath: true,
                                                path: [
                                                       { tag: 'value',
                                                         value: { value: _descriptor_10.toValue(12n),
                                                                  alignment: _descriptor_10.alignment() } }] } },
                                       { addi: { immediate: parseInt(__compactRuntime.valueToBigInt(
                                                              { value: _descriptor_8.toValue(tmp_0),
                                                                alignment: _descriptor_8.alignment() }
                                                                .value
                                                            )) } },
                                       { ins: { cached: true, n: 1 } }]);
    const seq_0 = _descriptor_1.fromValue(__compactRuntime.queryLedgerState(context,
                                                                            partialProofData,
                                                                            [
                                                                             { dup: { n: 0 } },
                                                                             { idx: { cached: false,
                                                                                      pushPath: false,
                                                                                      path: [
                                                                                             { tag: 'value',
                                                                                               value: { value: _descriptor_10.toValue(12n),
                                                                                                        alignment: _descriptor_10.alignment() } }] } },
                                                                             { popeq: { cached: true,
                                                                                        result: undefined } }]).value);
    const entry_0 = { identityHash: targetKeyId_0,
                      levelCommitment: commitment_0,
                      actingAdmin: callerKey_0 };
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { idx: { cached: false,
                                                pushPath: true,
                                                path: [
                                                       { tag: 'value',
                                                         value: { value: _descriptor_10.toValue(11n),
                                                                  alignment: _descriptor_10.alignment() } }] } },
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_1.toValue(seq_0),
                                                                                              alignment: _descriptor_1.alignment() }).encode() } },
                                       { push: { storage: true,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_9.toValue(entry_0),
                                                                                              alignment: _descriptor_9.alignment() }).encode() } },
                                       { ins: { cached: false, n: 1 } },
                                       { ins: { cached: true, n: 1 } }]);
    return [];
  }
  _setProjectInfo_0(context,
                    partialProofData,
                    pubKeyX_0,
                    pubKeyY_0,
                    sigRx_0,
                    sigRy_0,
                    sigS_0,
                    nonce_0,
                    nameHash_0,
                    descriptionHash_0,
                    scopeHash_0,
                    rand_0)
  {
    const payloadDigest_0 = this._setProjectInfoDigest_0(nameHash_0,
                                                         descriptionHash_0,
                                                         scopeHash_0,
                                                         rand_0);
    const callerKey_0 = this._verifySignedCaller_0(context,
                                                   partialProofData,
                                                   pubKeyX_0,
                                                   pubKeyY_0,
                                                   sigRx_0,
                                                   sigRy_0,
                                                   sigS_0,
                                                   nonce_0,
                                                   payloadDigest_0);
    __compactRuntime.assert(this._hasRole_0(context,
                                            partialProofData,
                                            callerKey_0,
                                            2),
                            'Only Admins can set project info');
    const value_0 = { nameHash: nameHash_0,
                      descriptionHash: descriptionHash_0,
                      scopeHash: scopeHash_0 };
    const tmp_0 = this._persistentCommit_2(value_0, rand_0);
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_10.toValue(9n),
                                                                                              alignment: _descriptor_10.alignment() }).encode() } },
                                       { push: { storage: true,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(tmp_0),
                                                                                              alignment: _descriptor_0.alignment() }).encode() } },
                                       { ins: { cached: false, n: 1 } }]);
    return [];
  }
  _submitTask_0(context,
                partialProofData,
                pubKeyX_0,
                pubKeyY_0,
                sigRx_0,
                sigRy_0,
                sigS_0,
                nonce_0,
                taskId_0,
                segmentId_0,
                timestamp_0,
                status_0,
                reportHash_0,
                measurementsHash_0,
                rand_0)
  {
    const payloadDigest_0 = this._submitTaskDigest_0(taskId_0,
                                                     segmentId_0,
                                                     timestamp_0,
                                                     status_0,
                                                     reportHash_0,
                                                     measurementsHash_0,
                                                     rand_0);
    const callerKey_0 = this._verifySignedCaller_0(context,
                                                   partialProofData,
                                                   pubKeyX_0,
                                                   pubKeyY_0,
                                                   sigRx_0,
                                                   sigRy_0,
                                                   sigS_0,
                                                   nonce_0,
                                                   payloadDigest_0);
    const isApproved_0 = _descriptor_5.fromValue(__compactRuntime.queryLedgerState(context,
                                                                                   partialProofData,
                                                                                   [
                                                                                    { dup: { n: 0 } },
                                                                                    { idx: { cached: false,
                                                                                             pushPath: false,
                                                                                             path: [
                                                                                                    { tag: 'value',
                                                                                                      value: { value: _descriptor_10.toValue(2n),
                                                                                                               alignment: _descriptor_10.alignment() } }] } },
                                                                                    { push: { storage: false,
                                                                                              value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(callerKey_0),
                                                                                                                                           alignment: _descriptor_0.alignment() }).encode() } },
                                                                                    'member',
                                                                                    { popeq: { cached: true,
                                                                                               result: undefined } }]).value);
    if (isApproved_0 !== true) {
      return false;
    } else {
      __compactRuntime.assert(this._isActive_0(context,
                                               partialProofData,
                                               callerKey_0),
                              'Contractor is deactivated');
      __compactRuntime.assert(!this._hasRole_0(context,
                                               partialProofData,
                                               callerKey_0,
                                               1),
                              'Auditors cannot write');
      const exists_0 = _descriptor_5.fromValue(__compactRuntime.queryLedgerState(context,
                                                                                 partialProofData,
                                                                                 [
                                                                                  { dup: { n: 0 } },
                                                                                  { idx: { cached: false,
                                                                                           pushPath: false,
                                                                                           path: [
                                                                                                  { tag: 'value',
                                                                                                    value: { value: _descriptor_10.toValue(1n),
                                                                                                             alignment: _descriptor_10.alignment() } }] } },
                                                                                  { push: { storage: false,
                                                                                            value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(taskId_0),
                                                                                                                                         alignment: _descriptor_0.alignment() }).encode() } },
                                                                                  'member',
                                                                                  { popeq: { cached: true,
                                                                                             result: undefined } }]).value);
      if (exists_0) {
        return false;
      } else {
        const value_0 = { taskId: taskId_0,
                          segmentId: segmentId_0,
                          contractorId: callerKey_0,
                          timestamp: timestamp_0,
                          status: status_0,
                          reportHash: reportHash_0,
                          measurementsHash: measurementsHash_0 };
        const commitment_0 = this._persistentCommit_0(value_0, rand_0);
        __compactRuntime.queryLedgerState(context,
                                          partialProofData,
                                          [
                                           { idx: { cached: false,
                                                    pushPath: true,
                                                    path: [
                                                           { tag: 'value',
                                                             value: { value: _descriptor_10.toValue(1n),
                                                                      alignment: _descriptor_10.alignment() } }] } },
                                           { push: { storage: false,
                                                     value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(taskId_0),
                                                                                                  alignment: _descriptor_0.alignment() }).encode() } },
                                           { push: { storage: true,
                                                     value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(commitment_0),
                                                                                                  alignment: _descriptor_0.alignment() }).encode() } },
                                           { ins: { cached: false, n: 1 } },
                                           { ins: { cached: true, n: 1 } }]);
        return true;
      }
    }
  }
  _getTaskStatus_0(context, partialProofData, taskId_0) {
    return _descriptor_0.fromValue(__compactRuntime.queryLedgerState(context,
                                                                     partialProofData,
                                                                     [
                                                                      { dup: { n: 0 } },
                                                                      { idx: { cached: false,
                                                                               pushPath: false,
                                                                               path: [
                                                                                      { tag: 'value',
                                                                                        value: { value: _descriptor_10.toValue(1n),
                                                                                                 alignment: _descriptor_10.alignment() } }] } },
                                                                      { idx: { cached: false,
                                                                               pushPath: false,
                                                                               path: [
                                                                                      { tag: 'value',
                                                                                        value: { value: _descriptor_0.toValue(taskId_0),
                                                                                                 alignment: _descriptor_0.alignment() } }] } },
                                                                      { popeq: { cached: false,
                                                                                 result: undefined } }]).value);
  }
  _discloseTaskDetails_0(context,
                         partialProofData,
                         pubKeyX_0,
                         pubKeyY_0,
                         sigRx_0,
                         sigRy_0,
                         sigS_0,
                         nonce_0,
                         taskId_0,
                         field_0)
  {
    const payloadDigest_0 = this._discloseDigest_0(taskId_0, field_0);
    const callerKey_0 = this._verifySignedCaller_0(context,
                                                   partialProofData,
                                                   pubKeyX_0,
                                                   pubKeyY_0,
                                                   sigRx_0,
                                                   sigRy_0,
                                                   sigS_0,
                                                   nonce_0,
                                                   payloadDigest_0);
    __compactRuntime.assert(this._hasRole_0(context,
                                            partialProofData,
                                            callerKey_0,
                                            1),
                            'Only Auditors can view private details');
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { idx: { cached: false,
                                                pushPath: true,
                                                path: [
                                                       { tag: 'value',
                                                         value: { value: _descriptor_10.toValue(5n),
                                                                  alignment: _descriptor_10.alignment() } }] } },
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(taskId_0),
                                                                                              alignment: _descriptor_0.alignment() }).encode() } },
                                       { push: { storage: true,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(callerKey_0),
                                                                                              alignment: _descriptor_0.alignment() }).encode() } },
                                       { ins: { cached: false, n: 1 } },
                                       { ins: { cached: true, n: 1 } }]);
    __compactRuntime.queryLedgerState(context,
                                      partialProofData,
                                      [
                                       { idx: { cached: false,
                                                pushPath: true,
                                                path: [
                                                       { tag: 'value',
                                                         value: { value: _descriptor_10.toValue(6n),
                                                                  alignment: _descriptor_10.alignment() } }] } },
                                       { push: { storage: false,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(taskId_0),
                                                                                              alignment: _descriptor_0.alignment() }).encode() } },
                                       { push: { storage: true,
                                                 value: __compactRuntime.StateValue.newCell({ value: _descriptor_7.toValue(field_0),
                                                                                              alignment: _descriptor_7.alignment() }).encode() } },
                                       { ins: { cached: false, n: 1 } },
                                       { ins: { cached: true, n: 1 } }]);
    return _descriptor_0.fromValue(__compactRuntime.queryLedgerState(context,
                                                                     partialProofData,
                                                                     [
                                                                      { dup: { n: 0 } },
                                                                      { idx: { cached: false,
                                                                               pushPath: false,
                                                                               path: [
                                                                                      { tag: 'value',
                                                                                        value: { value: _descriptor_10.toValue(1n),
                                                                                                 alignment: _descriptor_10.alignment() } }] } },
                                                                      { idx: { cached: false,
                                                                               pushPath: false,
                                                                               path: [
                                                                                      { tag: 'value',
                                                                                        value: { value: _descriptor_0.toValue(taskId_0),
                                                                                                 alignment: _descriptor_0.alignment() } }] } },
                                                                      { popeq: { cached: false,
                                                                                 result: undefined } }]).value);
  }
  _deriveKeyIdPure_0(pubKeyX_0, pubKeyY_0) {
    return this._deriveKeyId_0(pubKeyX_0, pubKeyY_0);
  }
  _computeChallengePure_0(sigRx_0,
                          sigRy_0,
                          pubKeyX_0,
                          pubKeyY_0,
                          nonce_0,
                          payloadDigest_0)
  {
    return this._computeChallenge_0(sigRx_0,
                                    sigRy_0,
                                    pubKeyX_0,
                                    pubKeyY_0,
                                    nonce_0,
                                    payloadDigest_0);
  }
  _onboardDigestPure_0(newUserPubKeyX_0, newUserPubKeyY_0, newRole_0) {
    return this._onboardDigest_0(newUserPubKeyX_0, newUserPubKeyY_0, newRole_0);
  }
  _jubjubDPure_0() { return this._jubjubD_0(); }
  _addContractorDigestPure_0(vendorPubKeyX_0, vendorPubKeyY_0) {
    return this._addContractorDigest_0(vendorPubKeyX_0, vendorPubKeyY_0);
  }
  _submitTaskDigestPure_0(taskId_0,
                          segmentId_0,
                          timestamp_0,
                          status_0,
                          reportHash_0,
                          measurementsHash_0,
                          rand_0)
  {
    return this._submitTaskDigest_0(taskId_0,
                                    segmentId_0,
                                    timestamp_0,
                                    status_0,
                                    reportHash_0,
                                    measurementsHash_0,
                                    rand_0);
  }
  _discloseDigestPure_0(taskId_0, field_0) {
    return this._discloseDigest_0(taskId_0, field_0);
  }
  _setIdentityStatusDigestPure_0(targetKeyId_0, active_0) {
    return this._setIdentityStatusDigest_0(targetKeyId_0, active_0);
  }
  _proposeOnboardDigestPure_0(newUserPubKeyX_0,
                              newUserPubKeyY_0,
                              requestedRole_0)
  {
    return this._proposeOnboardDigest_0(newUserPubKeyX_0,
                                        newUserPubKeyY_0,
                                        requestedRole_0);
  }
  _approvePendingOnboardDigestPure_0(targetKeyId_0) {
    return this._approvePendingOnboardDigest_0(targetKeyId_0);
  }
  _setMemberAccessDigestPure_0(targetKeyId_0, level_0, rand_0) {
    return this._setMemberAccessDigest_0(targetKeyId_0, level_0, rand_0);
  }
  _setProjectInfoDigestPure_0(nameHash_0, descriptionHash_0, scopeHash_0, rand_0)
  {
    return this._setProjectInfoDigest_0(nameHash_0,
                                        descriptionHash_0,
                                        scopeHash_0,
                                        rand_0);
  }
  _accessLevelMeetsPure_0(level_0, required_0) {
    const t_0 = this._accessLevelRank_0(level_0);
    return t_0 >= this._accessLevelRank_0(required_0);
  }
  _submitTaskCommitmentPure_0(taskId_0,
                              segmentId_0,
                              contractorId_0,
                              timestamp_0,
                              status_0,
                              reportHash_0,
                              measurementsHash_0,
                              rand_0)
  {
    const value_0 = { taskId: taskId_0,
                      segmentId: segmentId_0,
                      contractorId: contractorId_0,
                      timestamp: timestamp_0,
                      status: status_0,
                      reportHash: reportHash_0,
                      measurementsHash: measurementsHash_0 };
    return this._persistentCommit_0(value_0, rand_0);
  }
  _memberAccessCommitmentPure_0(level_0, rand_0) {
    const value_0 = { level: level_0 };
    return this._persistentCommit_1(value_0, rand_0);
  }
  _projectInfoCommitmentPure_0(nameHash_0,
                               descriptionHash_0,
                               scopeHash_0,
                               rand_0)
  {
    const value_0 = { nameHash: nameHash_0,
                      descriptionHash: descriptionHash_0,
                      scopeHash: scopeHash_0 };
    return this._persistentCommit_2(value_0, rand_0);
  }
  _equal_0(x0, y0) {
    {
      let x1 = x0.x;
      let y1 = y0.x;
      if (x1 !== y1) { return false; }
    }
    {
      let x1 = x0.y;
      let y1 = y0.y;
      if (x1 !== y1) { return false; }
    }
    return true;
  }
  _equal_1(x0, y0) {
    {
      let x1 = x0.x;
      let y1 = y0.x;
      if (x1 !== y1) { return false; }
    }
    {
      let x1 = x0.y;
      let y1 = y0.y;
      if (x1 !== y1) { return false; }
    }
    return true;
  }
}
export function ledger(stateOrChargedState) {
  const state = stateOrChargedState instanceof __compactRuntime.StateValue ? stateOrChargedState : stateOrChargedState.state;
  const chargedState = stateOrChargedState instanceof __compactRuntime.StateValue ? new __compactRuntime.ChargedState(stateOrChargedState) : stateOrChargedState;
  const context = {
    currentQueryContext: new __compactRuntime.QueryContext(chargedState, __compactRuntime.dummyContractAddress()),
    costModel: __compactRuntime.CostModel.initialCostModel()
  };
  const partialProofData = {
    input: { value: [], alignment: [] },
    output: undefined,
    publicTranscript: [],
    privateTranscriptOutputs: []
  };
  return {
    roleRegistry: {
      isEmpty(...args_0) {
        if (args_0.length !== 0) {
          throw new __compactRuntime.CompactError(`isEmpty: expected 0 arguments, received ${args_0.length}`);
        }
        return _descriptor_5.fromValue(__compactRuntime.queryLedgerState(context,
                                                                         partialProofData,
                                                                         [
                                                                          { dup: { n: 0 } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_10.toValue(0n),
                                                                                                     alignment: _descriptor_10.alignment() } }] } },
                                                                          'size',
                                                                          { push: { storage: false,
                                                                                    value: __compactRuntime.StateValue.newCell({ value: _descriptor_1.toValue(0n),
                                                                                                                                 alignment: _descriptor_1.alignment() }).encode() } },
                                                                          'eq',
                                                                          { popeq: { cached: true,
                                                                                     result: undefined } }]).value);
      },
      size(...args_0) {
        if (args_0.length !== 0) {
          throw new __compactRuntime.CompactError(`size: expected 0 arguments, received ${args_0.length}`);
        }
        return _descriptor_1.fromValue(__compactRuntime.queryLedgerState(context,
                                                                         partialProofData,
                                                                         [
                                                                          { dup: { n: 0 } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_10.toValue(0n),
                                                                                                     alignment: _descriptor_10.alignment() } }] } },
                                                                          'size',
                                                                          { popeq: { cached: true,
                                                                                     result: undefined } }]).value);
      },
      member(...args_0) {
        if (args_0.length !== 1) {
          throw new __compactRuntime.CompactError(`member: expected 1 argument, received ${args_0.length}`);
        }
        const key_0 = args_0[0];
        if (!(key_0.buffer instanceof ArrayBuffer && key_0.BYTES_PER_ELEMENT === 1 && key_0.length === 32)) {
          __compactRuntime.typeError('member',
                                     'argument 1',
                                     'pipeline2.compact line 203 char 1',
                                     'Bytes<32>',
                                     key_0)
        }
        return _descriptor_5.fromValue(__compactRuntime.queryLedgerState(context,
                                                                         partialProofData,
                                                                         [
                                                                          { dup: { n: 0 } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_10.toValue(0n),
                                                                                                     alignment: _descriptor_10.alignment() } }] } },
                                                                          { push: { storage: false,
                                                                                    value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(key_0),
                                                                                                                                 alignment: _descriptor_0.alignment() }).encode() } },
                                                                          'member',
                                                                          { popeq: { cached: true,
                                                                                     result: undefined } }]).value);
      },
      lookup(...args_0) {
        if (args_0.length !== 1) {
          throw new __compactRuntime.CompactError(`lookup: expected 1 argument, received ${args_0.length}`);
        }
        const key_0 = args_0[0];
        if (!(key_0.buffer instanceof ArrayBuffer && key_0.BYTES_PER_ELEMENT === 1 && key_0.length === 32)) {
          __compactRuntime.typeError('lookup',
                                     'argument 1',
                                     'pipeline2.compact line 203 char 1',
                                     'Bytes<32>',
                                     key_0)
        }
        return _descriptor_6.fromValue(__compactRuntime.queryLedgerState(context,
                                                                         partialProofData,
                                                                         [
                                                                          { dup: { n: 0 } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_10.toValue(0n),
                                                                                                     alignment: _descriptor_10.alignment() } }] } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_0.toValue(key_0),
                                                                                                     alignment: _descriptor_0.alignment() } }] } },
                                                                          { popeq: { cached: false,
                                                                                     result: undefined } }]).value);
      },
      [Symbol.iterator](...args_0) {
        if (args_0.length !== 0) {
          throw new __compactRuntime.CompactError(`iter: expected 0 arguments, received ${args_0.length}`);
        }
        const self_0 = state.asArray()[0];
        return self_0.asMap().keys().map(  (key) => {    const value = self_0.asMap().get(key).asCell();    return [      _descriptor_0.fromValue(key.value),      _descriptor_6.fromValue(value.value)    ];  })[Symbol.iterator]();
      }
    },
    taskCommitments: {
      isEmpty(...args_0) {
        if (args_0.length !== 0) {
          throw new __compactRuntime.CompactError(`isEmpty: expected 0 arguments, received ${args_0.length}`);
        }
        return _descriptor_5.fromValue(__compactRuntime.queryLedgerState(context,
                                                                         partialProofData,
                                                                         [
                                                                          { dup: { n: 0 } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_10.toValue(1n),
                                                                                                     alignment: _descriptor_10.alignment() } }] } },
                                                                          'size',
                                                                          { push: { storage: false,
                                                                                    value: __compactRuntime.StateValue.newCell({ value: _descriptor_1.toValue(0n),
                                                                                                                                 alignment: _descriptor_1.alignment() }).encode() } },
                                                                          'eq',
                                                                          { popeq: { cached: true,
                                                                                     result: undefined } }]).value);
      },
      size(...args_0) {
        if (args_0.length !== 0) {
          throw new __compactRuntime.CompactError(`size: expected 0 arguments, received ${args_0.length}`);
        }
        return _descriptor_1.fromValue(__compactRuntime.queryLedgerState(context,
                                                                         partialProofData,
                                                                         [
                                                                          { dup: { n: 0 } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_10.toValue(1n),
                                                                                                     alignment: _descriptor_10.alignment() } }] } },
                                                                          'size',
                                                                          { popeq: { cached: true,
                                                                                     result: undefined } }]).value);
      },
      member(...args_0) {
        if (args_0.length !== 1) {
          throw new __compactRuntime.CompactError(`member: expected 1 argument, received ${args_0.length}`);
        }
        const key_0 = args_0[0];
        if (!(key_0.buffer instanceof ArrayBuffer && key_0.BYTES_PER_ELEMENT === 1 && key_0.length === 32)) {
          __compactRuntime.typeError('member',
                                     'argument 1',
                                     'pipeline2.compact line 216 char 1',
                                     'Bytes<32>',
                                     key_0)
        }
        return _descriptor_5.fromValue(__compactRuntime.queryLedgerState(context,
                                                                         partialProofData,
                                                                         [
                                                                          { dup: { n: 0 } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_10.toValue(1n),
                                                                                                     alignment: _descriptor_10.alignment() } }] } },
                                                                          { push: { storage: false,
                                                                                    value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(key_0),
                                                                                                                                 alignment: _descriptor_0.alignment() }).encode() } },
                                                                          'member',
                                                                          { popeq: { cached: true,
                                                                                     result: undefined } }]).value);
      },
      lookup(...args_0) {
        if (args_0.length !== 1) {
          throw new __compactRuntime.CompactError(`lookup: expected 1 argument, received ${args_0.length}`);
        }
        const key_0 = args_0[0];
        if (!(key_0.buffer instanceof ArrayBuffer && key_0.BYTES_PER_ELEMENT === 1 && key_0.length === 32)) {
          __compactRuntime.typeError('lookup',
                                     'argument 1',
                                     'pipeline2.compact line 216 char 1',
                                     'Bytes<32>',
                                     key_0)
        }
        return _descriptor_0.fromValue(__compactRuntime.queryLedgerState(context,
                                                                         partialProofData,
                                                                         [
                                                                          { dup: { n: 0 } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_10.toValue(1n),
                                                                                                     alignment: _descriptor_10.alignment() } }] } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_0.toValue(key_0),
                                                                                                     alignment: _descriptor_0.alignment() } }] } },
                                                                          { popeq: { cached: false,
                                                                                     result: undefined } }]).value);
      },
      [Symbol.iterator](...args_0) {
        if (args_0.length !== 0) {
          throw new __compactRuntime.CompactError(`iter: expected 0 arguments, received ${args_0.length}`);
        }
        const self_0 = state.asArray()[1];
        return self_0.asMap().keys().map(  (key) => {    const value = self_0.asMap().get(key).asCell();    return [      _descriptor_0.fromValue(key.value),      _descriptor_0.fromValue(value.value)    ];  })[Symbol.iterator]();
      }
    },
    approvedContractors: {
      isEmpty(...args_0) {
        if (args_0.length !== 0) {
          throw new __compactRuntime.CompactError(`isEmpty: expected 0 arguments, received ${args_0.length}`);
        }
        return _descriptor_5.fromValue(__compactRuntime.queryLedgerState(context,
                                                                         partialProofData,
                                                                         [
                                                                          { dup: { n: 0 } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_10.toValue(2n),
                                                                                                     alignment: _descriptor_10.alignment() } }] } },
                                                                          'size',
                                                                          { push: { storage: false,
                                                                                    value: __compactRuntime.StateValue.newCell({ value: _descriptor_1.toValue(0n),
                                                                                                                                 alignment: _descriptor_1.alignment() }).encode() } },
                                                                          'eq',
                                                                          { popeq: { cached: true,
                                                                                     result: undefined } }]).value);
      },
      size(...args_0) {
        if (args_0.length !== 0) {
          throw new __compactRuntime.CompactError(`size: expected 0 arguments, received ${args_0.length}`);
        }
        return _descriptor_1.fromValue(__compactRuntime.queryLedgerState(context,
                                                                         partialProofData,
                                                                         [
                                                                          { dup: { n: 0 } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_10.toValue(2n),
                                                                                                     alignment: _descriptor_10.alignment() } }] } },
                                                                          'size',
                                                                          { popeq: { cached: true,
                                                                                     result: undefined } }]).value);
      },
      member(...args_0) {
        if (args_0.length !== 1) {
          throw new __compactRuntime.CompactError(`member: expected 1 argument, received ${args_0.length}`);
        }
        const key_0 = args_0[0];
        if (!(key_0.buffer instanceof ArrayBuffer && key_0.BYTES_PER_ELEMENT === 1 && key_0.length === 32)) {
          __compactRuntime.typeError('member',
                                     'argument 1',
                                     'pipeline2.compact line 218 char 1',
                                     'Bytes<32>',
                                     key_0)
        }
        return _descriptor_5.fromValue(__compactRuntime.queryLedgerState(context,
                                                                         partialProofData,
                                                                         [
                                                                          { dup: { n: 0 } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_10.toValue(2n),
                                                                                                     alignment: _descriptor_10.alignment() } }] } },
                                                                          { push: { storage: false,
                                                                                    value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(key_0),
                                                                                                                                 alignment: _descriptor_0.alignment() }).encode() } },
                                                                          'member',
                                                                          { popeq: { cached: true,
                                                                                     result: undefined } }]).value);
      },
      lookup(...args_0) {
        if (args_0.length !== 1) {
          throw new __compactRuntime.CompactError(`lookup: expected 1 argument, received ${args_0.length}`);
        }
        const key_0 = args_0[0];
        if (!(key_0.buffer instanceof ArrayBuffer && key_0.BYTES_PER_ELEMENT === 1 && key_0.length === 32)) {
          __compactRuntime.typeError('lookup',
                                     'argument 1',
                                     'pipeline2.compact line 218 char 1',
                                     'Bytes<32>',
                                     key_0)
        }
        return _descriptor_5.fromValue(__compactRuntime.queryLedgerState(context,
                                                                         partialProofData,
                                                                         [
                                                                          { dup: { n: 0 } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_10.toValue(2n),
                                                                                                     alignment: _descriptor_10.alignment() } }] } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_0.toValue(key_0),
                                                                                                     alignment: _descriptor_0.alignment() } }] } },
                                                                          { popeq: { cached: false,
                                                                                     result: undefined } }]).value);
      },
      [Symbol.iterator](...args_0) {
        if (args_0.length !== 0) {
          throw new __compactRuntime.CompactError(`iter: expected 0 arguments, received ${args_0.length}`);
        }
        const self_0 = state.asArray()[2];
        return self_0.asMap().keys().map(  (key) => {    const value = self_0.asMap().get(key).asCell();    return [      _descriptor_0.fromValue(key.value),      _descriptor_5.fromValue(value.value)    ];  })[Symbol.iterator]();
      }
    },
    nonces: {
      isEmpty(...args_0) {
        if (args_0.length !== 0) {
          throw new __compactRuntime.CompactError(`isEmpty: expected 0 arguments, received ${args_0.length}`);
        }
        return _descriptor_5.fromValue(__compactRuntime.queryLedgerState(context,
                                                                         partialProofData,
                                                                         [
                                                                          { dup: { n: 0 } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_10.toValue(4n),
                                                                                                     alignment: _descriptor_10.alignment() } }] } },
                                                                          'size',
                                                                          { push: { storage: false,
                                                                                    value: __compactRuntime.StateValue.newCell({ value: _descriptor_1.toValue(0n),
                                                                                                                                 alignment: _descriptor_1.alignment() }).encode() } },
                                                                          'eq',
                                                                          { popeq: { cached: true,
                                                                                     result: undefined } }]).value);
      },
      size(...args_0) {
        if (args_0.length !== 0) {
          throw new __compactRuntime.CompactError(`size: expected 0 arguments, received ${args_0.length}`);
        }
        return _descriptor_1.fromValue(__compactRuntime.queryLedgerState(context,
                                                                         partialProofData,
                                                                         [
                                                                          { dup: { n: 0 } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_10.toValue(4n),
                                                                                                     alignment: _descriptor_10.alignment() } }] } },
                                                                          'size',
                                                                          { popeq: { cached: true,
                                                                                     result: undefined } }]).value);
      },
      member(...args_0) {
        if (args_0.length !== 1) {
          throw new __compactRuntime.CompactError(`member: expected 1 argument, received ${args_0.length}`);
        }
        const key_0 = args_0[0];
        if (!(key_0.buffer instanceof ArrayBuffer && key_0.BYTES_PER_ELEMENT === 1 && key_0.length === 32)) {
          __compactRuntime.typeError('member',
                                     'argument 1',
                                     'pipeline2.compact line 228 char 1',
                                     'Bytes<32>',
                                     key_0)
        }
        return _descriptor_5.fromValue(__compactRuntime.queryLedgerState(context,
                                                                         partialProofData,
                                                                         [
                                                                          { dup: { n: 0 } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_10.toValue(4n),
                                                                                                     alignment: _descriptor_10.alignment() } }] } },
                                                                          { push: { storage: false,
                                                                                    value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(key_0),
                                                                                                                                 alignment: _descriptor_0.alignment() }).encode() } },
                                                                          'member',
                                                                          { popeq: { cached: true,
                                                                                     result: undefined } }]).value);
      },
      lookup(...args_0) {
        if (args_0.length !== 1) {
          throw new __compactRuntime.CompactError(`lookup: expected 1 argument, received ${args_0.length}`);
        }
        const key_0 = args_0[0];
        if (!(key_0.buffer instanceof ArrayBuffer && key_0.BYTES_PER_ELEMENT === 1 && key_0.length === 32)) {
          __compactRuntime.typeError('lookup',
                                     'argument 1',
                                     'pipeline2.compact line 228 char 1',
                                     'Bytes<32>',
                                     key_0)
        }
        return _descriptor_1.fromValue(__compactRuntime.queryLedgerState(context,
                                                                         partialProofData,
                                                                         [
                                                                          { dup: { n: 0 } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_10.toValue(4n),
                                                                                                     alignment: _descriptor_10.alignment() } }] } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_0.toValue(key_0),
                                                                                                     alignment: _descriptor_0.alignment() } }] } },
                                                                          { popeq: { cached: false,
                                                                                     result: undefined } }]).value);
      },
      [Symbol.iterator](...args_0) {
        if (args_0.length !== 0) {
          throw new __compactRuntime.CompactError(`iter: expected 0 arguments, received ${args_0.length}`);
        }
        const self_0 = state.asArray()[4];
        return self_0.asMap().keys().map(  (key) => {    const value = self_0.asMap().get(key).asCell();    return [      _descriptor_0.fromValue(key.value),      _descriptor_1.fromValue(value.value)    ];  })[Symbol.iterator]();
      }
    },
    identityStatus: {
      isEmpty(...args_0) {
        if (args_0.length !== 0) {
          throw new __compactRuntime.CompactError(`isEmpty: expected 0 arguments, received ${args_0.length}`);
        }
        return _descriptor_5.fromValue(__compactRuntime.queryLedgerState(context,
                                                                         partialProofData,
                                                                         [
                                                                          { dup: { n: 0 } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_10.toValue(7n),
                                                                                                     alignment: _descriptor_10.alignment() } }] } },
                                                                          'size',
                                                                          { push: { storage: false,
                                                                                    value: __compactRuntime.StateValue.newCell({ value: _descriptor_1.toValue(0n),
                                                                                                                                 alignment: _descriptor_1.alignment() }).encode() } },
                                                                          'eq',
                                                                          { popeq: { cached: true,
                                                                                     result: undefined } }]).value);
      },
      size(...args_0) {
        if (args_0.length !== 0) {
          throw new __compactRuntime.CompactError(`size: expected 0 arguments, received ${args_0.length}`);
        }
        return _descriptor_1.fromValue(__compactRuntime.queryLedgerState(context,
                                                                         partialProofData,
                                                                         [
                                                                          { dup: { n: 0 } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_10.toValue(7n),
                                                                                                     alignment: _descriptor_10.alignment() } }] } },
                                                                          'size',
                                                                          { popeq: { cached: true,
                                                                                     result: undefined } }]).value);
      },
      member(...args_0) {
        if (args_0.length !== 1) {
          throw new __compactRuntime.CompactError(`member: expected 1 argument, received ${args_0.length}`);
        }
        const key_0 = args_0[0];
        if (!(key_0.buffer instanceof ArrayBuffer && key_0.BYTES_PER_ELEMENT === 1 && key_0.length === 32)) {
          __compactRuntime.typeError('member',
                                     'argument 1',
                                     'pipeline2.compact line 268 char 1',
                                     'Bytes<32>',
                                     key_0)
        }
        return _descriptor_5.fromValue(__compactRuntime.queryLedgerState(context,
                                                                         partialProofData,
                                                                         [
                                                                          { dup: { n: 0 } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_10.toValue(7n),
                                                                                                     alignment: _descriptor_10.alignment() } }] } },
                                                                          { push: { storage: false,
                                                                                    value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(key_0),
                                                                                                                                 alignment: _descriptor_0.alignment() }).encode() } },
                                                                          'member',
                                                                          { popeq: { cached: true,
                                                                                     result: undefined } }]).value);
      },
      lookup(...args_0) {
        if (args_0.length !== 1) {
          throw new __compactRuntime.CompactError(`lookup: expected 1 argument, received ${args_0.length}`);
        }
        const key_0 = args_0[0];
        if (!(key_0.buffer instanceof ArrayBuffer && key_0.BYTES_PER_ELEMENT === 1 && key_0.length === 32)) {
          __compactRuntime.typeError('lookup',
                                     'argument 1',
                                     'pipeline2.compact line 268 char 1',
                                     'Bytes<32>',
                                     key_0)
        }
        return _descriptor_5.fromValue(__compactRuntime.queryLedgerState(context,
                                                                         partialProofData,
                                                                         [
                                                                          { dup: { n: 0 } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_10.toValue(7n),
                                                                                                     alignment: _descriptor_10.alignment() } }] } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_0.toValue(key_0),
                                                                                                     alignment: _descriptor_0.alignment() } }] } },
                                                                          { popeq: { cached: false,
                                                                                     result: undefined } }]).value);
      },
      [Symbol.iterator](...args_0) {
        if (args_0.length !== 0) {
          throw new __compactRuntime.CompactError(`iter: expected 0 arguments, received ${args_0.length}`);
        }
        const self_0 = state.asArray()[7];
        return self_0.asMap().keys().map(  (key) => {    const value = self_0.asMap().get(key).asCell();    return [      _descriptor_0.fromValue(key.value),      _descriptor_5.fromValue(value.value)    ];  })[Symbol.iterator]();
      }
    },
    get projectInfoCommitment() {
      return _descriptor_0.fromValue(__compactRuntime.queryLedgerState(context,
                                                                       partialProofData,
                                                                       [
                                                                        { dup: { n: 0 } },
                                                                        { idx: { cached: false,
                                                                                 pushPath: false,
                                                                                 path: [
                                                                                        { tag: 'value',
                                                                                          value: { value: _descriptor_10.toValue(9n),
                                                                                                   alignment: _descriptor_10.alignment() } }] } },
                                                                        { popeq: { cached: false,
                                                                                   result: undefined } }]).value);
    },
    memberCommitments: {
      isEmpty(...args_0) {
        if (args_0.length !== 0) {
          throw new __compactRuntime.CompactError(`isEmpty: expected 0 arguments, received ${args_0.length}`);
        }
        return _descriptor_5.fromValue(__compactRuntime.queryLedgerState(context,
                                                                         partialProofData,
                                                                         [
                                                                          { dup: { n: 0 } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_10.toValue(10n),
                                                                                                     alignment: _descriptor_10.alignment() } }] } },
                                                                          'size',
                                                                          { push: { storage: false,
                                                                                    value: __compactRuntime.StateValue.newCell({ value: _descriptor_1.toValue(0n),
                                                                                                                                 alignment: _descriptor_1.alignment() }).encode() } },
                                                                          'eq',
                                                                          { popeq: { cached: true,
                                                                                     result: undefined } }]).value);
      },
      size(...args_0) {
        if (args_0.length !== 0) {
          throw new __compactRuntime.CompactError(`size: expected 0 arguments, received ${args_0.length}`);
        }
        return _descriptor_1.fromValue(__compactRuntime.queryLedgerState(context,
                                                                         partialProofData,
                                                                         [
                                                                          { dup: { n: 0 } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_10.toValue(10n),
                                                                                                     alignment: _descriptor_10.alignment() } }] } },
                                                                          'size',
                                                                          { popeq: { cached: true,
                                                                                     result: undefined } }]).value);
      },
      member(...args_0) {
        if (args_0.length !== 1) {
          throw new __compactRuntime.CompactError(`member: expected 1 argument, received ${args_0.length}`);
        }
        const key_0 = args_0[0];
        if (!(key_0.buffer instanceof ArrayBuffer && key_0.BYTES_PER_ELEMENT === 1 && key_0.length === 32)) {
          __compactRuntime.typeError('member',
                                     'argument 1',
                                     'pipeline2.compact line 336 char 1',
                                     'Bytes<32>',
                                     key_0)
        }
        return _descriptor_5.fromValue(__compactRuntime.queryLedgerState(context,
                                                                         partialProofData,
                                                                         [
                                                                          { dup: { n: 0 } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_10.toValue(10n),
                                                                                                     alignment: _descriptor_10.alignment() } }] } },
                                                                          { push: { storage: false,
                                                                                    value: __compactRuntime.StateValue.newCell({ value: _descriptor_0.toValue(key_0),
                                                                                                                                 alignment: _descriptor_0.alignment() }).encode() } },
                                                                          'member',
                                                                          { popeq: { cached: true,
                                                                                     result: undefined } }]).value);
      },
      lookup(...args_0) {
        if (args_0.length !== 1) {
          throw new __compactRuntime.CompactError(`lookup: expected 1 argument, received ${args_0.length}`);
        }
        const key_0 = args_0[0];
        if (!(key_0.buffer instanceof ArrayBuffer && key_0.BYTES_PER_ELEMENT === 1 && key_0.length === 32)) {
          __compactRuntime.typeError('lookup',
                                     'argument 1',
                                     'pipeline2.compact line 336 char 1',
                                     'Bytes<32>',
                                     key_0)
        }
        return _descriptor_0.fromValue(__compactRuntime.queryLedgerState(context,
                                                                         partialProofData,
                                                                         [
                                                                          { dup: { n: 0 } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_10.toValue(10n),
                                                                                                     alignment: _descriptor_10.alignment() } }] } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_0.toValue(key_0),
                                                                                                     alignment: _descriptor_0.alignment() } }] } },
                                                                          { popeq: { cached: false,
                                                                                     result: undefined } }]).value);
      },
      [Symbol.iterator](...args_0) {
        if (args_0.length !== 0) {
          throw new __compactRuntime.CompactError(`iter: expected 0 arguments, received ${args_0.length}`);
        }
        const self_0 = state.asArray()[10];
        return self_0.asMap().keys().map(  (key) => {    const value = self_0.asMap().get(key).asCell();    return [      _descriptor_0.fromValue(key.value),      _descriptor_0.fromValue(value.value)    ];  })[Symbol.iterator]();
      }
    },
    membershipLog: {
      isEmpty(...args_0) {
        if (args_0.length !== 0) {
          throw new __compactRuntime.CompactError(`isEmpty: expected 0 arguments, received ${args_0.length}`);
        }
        return _descriptor_5.fromValue(__compactRuntime.queryLedgerState(context,
                                                                         partialProofData,
                                                                         [
                                                                          { dup: { n: 0 } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_10.toValue(11n),
                                                                                                     alignment: _descriptor_10.alignment() } }] } },
                                                                          'size',
                                                                          { push: { storage: false,
                                                                                    value: __compactRuntime.StateValue.newCell({ value: _descriptor_1.toValue(0n),
                                                                                                                                 alignment: _descriptor_1.alignment() }).encode() } },
                                                                          'eq',
                                                                          { popeq: { cached: true,
                                                                                     result: undefined } }]).value);
      },
      size(...args_0) {
        if (args_0.length !== 0) {
          throw new __compactRuntime.CompactError(`size: expected 0 arguments, received ${args_0.length}`);
        }
        return _descriptor_1.fromValue(__compactRuntime.queryLedgerState(context,
                                                                         partialProofData,
                                                                         [
                                                                          { dup: { n: 0 } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_10.toValue(11n),
                                                                                                     alignment: _descriptor_10.alignment() } }] } },
                                                                          'size',
                                                                          { popeq: { cached: true,
                                                                                     result: undefined } }]).value);
      },
      member(...args_0) {
        if (args_0.length !== 1) {
          throw new __compactRuntime.CompactError(`member: expected 1 argument, received ${args_0.length}`);
        }
        const key_0 = args_0[0];
        if (!(typeof(key_0) === 'bigint' && key_0 >= 0n && key_0 <= 18446744073709551615n)) {
          __compactRuntime.typeError('member',
                                     'argument 1',
                                     'pipeline2.compact line 355 char 1',
                                     'Uint<0..18446744073709551616>',
                                     key_0)
        }
        return _descriptor_5.fromValue(__compactRuntime.queryLedgerState(context,
                                                                         partialProofData,
                                                                         [
                                                                          { dup: { n: 0 } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_10.toValue(11n),
                                                                                                     alignment: _descriptor_10.alignment() } }] } },
                                                                          { push: { storage: false,
                                                                                    value: __compactRuntime.StateValue.newCell({ value: _descriptor_1.toValue(key_0),
                                                                                                                                 alignment: _descriptor_1.alignment() }).encode() } },
                                                                          'member',
                                                                          { popeq: { cached: true,
                                                                                     result: undefined } }]).value);
      },
      lookup(...args_0) {
        if (args_0.length !== 1) {
          throw new __compactRuntime.CompactError(`lookup: expected 1 argument, received ${args_0.length}`);
        }
        const key_0 = args_0[0];
        if (!(typeof(key_0) === 'bigint' && key_0 >= 0n && key_0 <= 18446744073709551615n)) {
          __compactRuntime.typeError('lookup',
                                     'argument 1',
                                     'pipeline2.compact line 355 char 1',
                                     'Uint<0..18446744073709551616>',
                                     key_0)
        }
        return _descriptor_9.fromValue(__compactRuntime.queryLedgerState(context,
                                                                         partialProofData,
                                                                         [
                                                                          { dup: { n: 0 } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_10.toValue(11n),
                                                                                                     alignment: _descriptor_10.alignment() } }] } },
                                                                          { idx: { cached: false,
                                                                                   pushPath: false,
                                                                                   path: [
                                                                                          { tag: 'value',
                                                                                            value: { value: _descriptor_1.toValue(key_0),
                                                                                                     alignment: _descriptor_1.alignment() } }] } },
                                                                          { popeq: { cached: false,
                                                                                     result: undefined } }]).value);
      },
      [Symbol.iterator](...args_0) {
        if (args_0.length !== 0) {
          throw new __compactRuntime.CompactError(`iter: expected 0 arguments, received ${args_0.length}`);
        }
        const self_0 = state.asArray()[11];
        return self_0.asMap().keys().map(  (key) => {    const value = self_0.asMap().get(key).asCell();    return [      _descriptor_1.fromValue(key.value),      _descriptor_9.fromValue(value.value)    ];  })[Symbol.iterator]();
      }
    },
    get membershipLogSeq() {
      return _descriptor_1.fromValue(__compactRuntime.queryLedgerState(context,
                                                                       partialProofData,
                                                                       [
                                                                        { dup: { n: 0 } },
                                                                        { idx: { cached: false,
                                                                                 pushPath: false,
                                                                                 path: [
                                                                                        { tag: 'value',
                                                                                          value: { value: _descriptor_10.toValue(12n),
                                                                                                   alignment: _descriptor_10.alignment() } }] } },
                                                                        { popeq: { cached: true,
                                                                                   result: undefined } }]).value);
    }
  };
}
const _emptyContext = {
  currentQueryContext: new __compactRuntime.QueryContext(new __compactRuntime.ContractState().data, __compactRuntime.dummyContractAddress())
};
const _dummyContract = new Contract({ });
export const pureCircuits = {
  deriveKeyIdPure: (...args_0) => {
    if (args_0.length !== 2) {
      throw new __compactRuntime.CompactError(`deriveKeyIdPure: expected 2 arguments (as invoked from Typescript), received ${args_0.length}`);
    }
    const pubKeyX_0 = args_0[0];
    const pubKeyY_0 = args_0[1];
    if (!(typeof(pubKeyX_0) === 'bigint' && pubKeyX_0 >= 0 && pubKeyX_0 <= __compactRuntime.MAX_FIELD)) {
      __compactRuntime.typeError('deriveKeyIdPure',
                                 'argument 1',
                                 'pipeline2.compact line 1250 char 1',
                                 'Field',
                                 pubKeyX_0)
    }
    if (!(typeof(pubKeyY_0) === 'bigint' && pubKeyY_0 >= 0 && pubKeyY_0 <= __compactRuntime.MAX_FIELD)) {
      __compactRuntime.typeError('deriveKeyIdPure',
                                 'argument 2',
                                 'pipeline2.compact line 1250 char 1',
                                 'Field',
                                 pubKeyY_0)
    }
    return _dummyContract._deriveKeyIdPure_0(pubKeyX_0, pubKeyY_0);
  },
  computeChallengePure: (...args_0) => {
    if (args_0.length !== 6) {
      throw new __compactRuntime.CompactError(`computeChallengePure: expected 6 arguments (as invoked from Typescript), received ${args_0.length}`);
    }
    const sigRx_0 = args_0[0];
    const sigRy_0 = args_0[1];
    const pubKeyX_0 = args_0[2];
    const pubKeyY_0 = args_0[3];
    const nonce_0 = args_0[4];
    const payloadDigest_0 = args_0[5];
    if (!(typeof(sigRx_0) === 'bigint' && sigRx_0 >= 0 && sigRx_0 <= __compactRuntime.MAX_FIELD)) {
      __compactRuntime.typeError('computeChallengePure',
                                 'argument 1',
                                 'pipeline2.compact line 1254 char 1',
                                 'Field',
                                 sigRx_0)
    }
    if (!(typeof(sigRy_0) === 'bigint' && sigRy_0 >= 0 && sigRy_0 <= __compactRuntime.MAX_FIELD)) {
      __compactRuntime.typeError('computeChallengePure',
                                 'argument 2',
                                 'pipeline2.compact line 1254 char 1',
                                 'Field',
                                 sigRy_0)
    }
    if (!(typeof(pubKeyX_0) === 'bigint' && pubKeyX_0 >= 0 && pubKeyX_0 <= __compactRuntime.MAX_FIELD)) {
      __compactRuntime.typeError('computeChallengePure',
                                 'argument 3',
                                 'pipeline2.compact line 1254 char 1',
                                 'Field',
                                 pubKeyX_0)
    }
    if (!(typeof(pubKeyY_0) === 'bigint' && pubKeyY_0 >= 0 && pubKeyY_0 <= __compactRuntime.MAX_FIELD)) {
      __compactRuntime.typeError('computeChallengePure',
                                 'argument 4',
                                 'pipeline2.compact line 1254 char 1',
                                 'Field',
                                 pubKeyY_0)
    }
    if (!(typeof(nonce_0) === 'bigint' && nonce_0 >= 0n && nonce_0 <= 18446744073709551615n)) {
      __compactRuntime.typeError('computeChallengePure',
                                 'argument 5',
                                 'pipeline2.compact line 1254 char 1',
                                 'Uint<0..18446744073709551616>',
                                 nonce_0)
    }
    if (!(typeof(payloadDigest_0) === 'bigint' && payloadDigest_0 >= 0 && payloadDigest_0 <= __compactRuntime.MAX_FIELD)) {
      __compactRuntime.typeError('computeChallengePure',
                                 'argument 6',
                                 'pipeline2.compact line 1254 char 1',
                                 'Field',
                                 payloadDigest_0)
    }
    return _dummyContract._computeChallengePure_0(sigRx_0,
                                                  sigRy_0,
                                                  pubKeyX_0,
                                                  pubKeyY_0,
                                                  nonce_0,
                                                  payloadDigest_0);
  },
  onboardDigestPure: (...args_0) => {
    if (args_0.length !== 3) {
      throw new __compactRuntime.CompactError(`onboardDigestPure: expected 3 arguments (as invoked from Typescript), received ${args_0.length}`);
    }
    const newUserPubKeyX_0 = args_0[0];
    const newUserPubKeyY_0 = args_0[1];
    const newRole_0 = args_0[2];
    if (!(typeof(newUserPubKeyX_0) === 'bigint' && newUserPubKeyX_0 >= 0 && newUserPubKeyX_0 <= __compactRuntime.MAX_FIELD)) {
      __compactRuntime.typeError('onboardDigestPure',
                                 'argument 1',
                                 'pipeline2.compact line 1265 char 1',
                                 'Field',
                                 newUserPubKeyX_0)
    }
    if (!(typeof(newUserPubKeyY_0) === 'bigint' && newUserPubKeyY_0 >= 0 && newUserPubKeyY_0 <= __compactRuntime.MAX_FIELD)) {
      __compactRuntime.typeError('onboardDigestPure',
                                 'argument 2',
                                 'pipeline2.compact line 1265 char 1',
                                 'Field',
                                 newUserPubKeyY_0)
    }
    if (!(typeof(newRole_0) === 'number' && newRole_0 >= 0 && newRole_0 <= 3)) {
      __compactRuntime.typeError('onboardDigestPure',
                                 'argument 3',
                                 'pipeline2.compact line 1265 char 1',
                                 'Enum<Role, CONTRACTOR, AUDITOR, ADMIN, HR>',
                                 newRole_0)
    }
    return _dummyContract._onboardDigestPure_0(newUserPubKeyX_0,
                                               newUserPubKeyY_0,
                                               newRole_0);
  },
  jubjubDPure: (...args_0) => {
    if (args_0.length !== 0) {
      throw new __compactRuntime.CompactError(`jubjubDPure: expected 0 arguments (as invoked from Typescript), received ${args_0.length}`);
    }
    return _dummyContract._jubjubDPure_0();
  },
  addContractorDigestPure: (...args_0) => {
    if (args_0.length !== 2) {
      throw new __compactRuntime.CompactError(`addContractorDigestPure: expected 2 arguments (as invoked from Typescript), received ${args_0.length}`);
    }
    const vendorPubKeyX_0 = args_0[0];
    const vendorPubKeyY_0 = args_0[1];
    if (!(typeof(vendorPubKeyX_0) === 'bigint' && vendorPubKeyX_0 >= 0 && vendorPubKeyX_0 <= __compactRuntime.MAX_FIELD)) {
      __compactRuntime.typeError('addContractorDigestPure',
                                 'argument 1',
                                 'pipeline2.compact line 1279 char 1',
                                 'Field',
                                 vendorPubKeyX_0)
    }
    if (!(typeof(vendorPubKeyY_0) === 'bigint' && vendorPubKeyY_0 >= 0 && vendorPubKeyY_0 <= __compactRuntime.MAX_FIELD)) {
      __compactRuntime.typeError('addContractorDigestPure',
                                 'argument 2',
                                 'pipeline2.compact line 1279 char 1',
                                 'Field',
                                 vendorPubKeyY_0)
    }
    return _dummyContract._addContractorDigestPure_0(vendorPubKeyX_0,
                                                     vendorPubKeyY_0);
  },
  submitTaskDigestPure: (...args_0) => {
    if (args_0.length !== 7) {
      throw new __compactRuntime.CompactError(`submitTaskDigestPure: expected 7 arguments (as invoked from Typescript), received ${args_0.length}`);
    }
    const taskId_0 = args_0[0];
    const segmentId_0 = args_0[1];
    const timestamp_0 = args_0[2];
    const status_0 = args_0[3];
    const reportHash_0 = args_0[4];
    const measurementsHash_0 = args_0[5];
    const rand_0 = args_0[6];
    if (!(taskId_0.buffer instanceof ArrayBuffer && taskId_0.BYTES_PER_ELEMENT === 1 && taskId_0.length === 32)) {
      __compactRuntime.typeError('submitTaskDigestPure',
                                 'argument 1',
                                 'pipeline2.compact line 1283 char 1',
                                 'Bytes<32>',
                                 taskId_0)
    }
    if (!(segmentId_0.buffer instanceof ArrayBuffer && segmentId_0.BYTES_PER_ELEMENT === 1 && segmentId_0.length === 32)) {
      __compactRuntime.typeError('submitTaskDigestPure',
                                 'argument 2',
                                 'pipeline2.compact line 1283 char 1',
                                 'Bytes<32>',
                                 segmentId_0)
    }
    if (!(typeof(timestamp_0) === 'bigint' && timestamp_0 >= 0n && timestamp_0 <= 18446744073709551615n)) {
      __compactRuntime.typeError('submitTaskDigestPure',
                                 'argument 3',
                                 'pipeline2.compact line 1283 char 1',
                                 'Uint<0..18446744073709551616>',
                                 timestamp_0)
    }
    if (!(typeof(status_0) === 'number' && status_0 >= 0 && status_0 <= 2)) {
      __compactRuntime.typeError('submitTaskDigestPure',
                                 'argument 4',
                                 'pipeline2.compact line 1283 char 1',
                                 'Enum<Status, PENDING, COMPLETED, FAILED>',
                                 status_0)
    }
    if (!(reportHash_0.buffer instanceof ArrayBuffer && reportHash_0.BYTES_PER_ELEMENT === 1 && reportHash_0.length === 32)) {
      __compactRuntime.typeError('submitTaskDigestPure',
                                 'argument 5',
                                 'pipeline2.compact line 1283 char 1',
                                 'Bytes<32>',
                                 reportHash_0)
    }
    if (!(measurementsHash_0.buffer instanceof ArrayBuffer && measurementsHash_0.BYTES_PER_ELEMENT === 1 && measurementsHash_0.length === 32)) {
      __compactRuntime.typeError('submitTaskDigestPure',
                                 'argument 6',
                                 'pipeline2.compact line 1283 char 1',
                                 'Bytes<32>',
                                 measurementsHash_0)
    }
    if (!(rand_0.buffer instanceof ArrayBuffer && rand_0.BYTES_PER_ELEMENT === 1 && rand_0.length === 32)) {
      __compactRuntime.typeError('submitTaskDigestPure',
                                 'argument 7',
                                 'pipeline2.compact line 1283 char 1',
                                 'Bytes<32>',
                                 rand_0)
    }
    return _dummyContract._submitTaskDigestPure_0(taskId_0,
                                                  segmentId_0,
                                                  timestamp_0,
                                                  status_0,
                                                  reportHash_0,
                                                  measurementsHash_0,
                                                  rand_0);
  },
  discloseDigestPure: (...args_0) => {
    if (args_0.length !== 2) {
      throw new __compactRuntime.CompactError(`discloseDigestPure: expected 2 arguments (as invoked from Typescript), received ${args_0.length}`);
    }
    const taskId_0 = args_0[0];
    const field_0 = args_0[1];
    if (!(taskId_0.buffer instanceof ArrayBuffer && taskId_0.BYTES_PER_ELEMENT === 1 && taskId_0.length === 32)) {
      __compactRuntime.typeError('discloseDigestPure',
                                 'argument 1',
                                 'pipeline2.compact line 1295 char 1',
                                 'Bytes<32>',
                                 taskId_0)
    }
    if (!(typeof(field_0) === 'number' && field_0 >= 0 && field_0 <= 2)) {
      __compactRuntime.typeError('discloseDigestPure',
                                 'argument 2',
                                 'pipeline2.compact line 1295 char 1',
                                 'Enum<DisclosureField, REPORT_HASH, MEASUREMENTS, ALL>',
                                 field_0)
    }
    return _dummyContract._discloseDigestPure_0(taskId_0, field_0);
  },
  setIdentityStatusDigestPure: (...args_0) => {
    if (args_0.length !== 2) {
      throw new __compactRuntime.CompactError(`setIdentityStatusDigestPure: expected 2 arguments (as invoked from Typescript), received ${args_0.length}`);
    }
    const targetKeyId_0 = args_0[0];
    const active_0 = args_0[1];
    if (!(targetKeyId_0.buffer instanceof ArrayBuffer && targetKeyId_0.BYTES_PER_ELEMENT === 1 && targetKeyId_0.length === 32)) {
      __compactRuntime.typeError('setIdentityStatusDigestPure',
                                 'argument 1',
                                 'pipeline2.compact line 1299 char 1',
                                 'Bytes<32>',
                                 targetKeyId_0)
    }
    if (!(typeof(active_0) === 'boolean')) {
      __compactRuntime.typeError('setIdentityStatusDigestPure',
                                 'argument 2',
                                 'pipeline2.compact line 1299 char 1',
                                 'Boolean',
                                 active_0)
    }
    return _dummyContract._setIdentityStatusDigestPure_0(targetKeyId_0, active_0);
  },
  proposeOnboardDigestPure: (...args_0) => {
    if (args_0.length !== 3) {
      throw new __compactRuntime.CompactError(`proposeOnboardDigestPure: expected 3 arguments (as invoked from Typescript), received ${args_0.length}`);
    }
    const newUserPubKeyX_0 = args_0[0];
    const newUserPubKeyY_0 = args_0[1];
    const requestedRole_0 = args_0[2];
    if (!(typeof(newUserPubKeyX_0) === 'bigint' && newUserPubKeyX_0 >= 0 && newUserPubKeyX_0 <= __compactRuntime.MAX_FIELD)) {
      __compactRuntime.typeError('proposeOnboardDigestPure',
                                 'argument 1',
                                 'pipeline2.compact line 1303 char 1',
                                 'Field',
                                 newUserPubKeyX_0)
    }
    if (!(typeof(newUserPubKeyY_0) === 'bigint' && newUserPubKeyY_0 >= 0 && newUserPubKeyY_0 <= __compactRuntime.MAX_FIELD)) {
      __compactRuntime.typeError('proposeOnboardDigestPure',
                                 'argument 2',
                                 'pipeline2.compact line 1303 char 1',
                                 'Field',
                                 newUserPubKeyY_0)
    }
    if (!(typeof(requestedRole_0) === 'number' && requestedRole_0 >= 0 && requestedRole_0 <= 3)) {
      __compactRuntime.typeError('proposeOnboardDigestPure',
                                 'argument 3',
                                 'pipeline2.compact line 1303 char 1',
                                 'Enum<Role, CONTRACTOR, AUDITOR, ADMIN, HR>',
                                 requestedRole_0)
    }
    return _dummyContract._proposeOnboardDigestPure_0(newUserPubKeyX_0,
                                                      newUserPubKeyY_0,
                                                      requestedRole_0);
  },
  approvePendingOnboardDigestPure: (...args_0) => {
    if (args_0.length !== 1) {
      throw new __compactRuntime.CompactError(`approvePendingOnboardDigestPure: expected 1 argument (as invoked from Typescript), received ${args_0.length}`);
    }
    const targetKeyId_0 = args_0[0];
    if (!(targetKeyId_0.buffer instanceof ArrayBuffer && targetKeyId_0.BYTES_PER_ELEMENT === 1 && targetKeyId_0.length === 32)) {
      __compactRuntime.typeError('approvePendingOnboardDigestPure',
                                 'argument 1',
                                 'pipeline2.compact line 1307 char 1',
                                 'Bytes<32>',
                                 targetKeyId_0)
    }
    return _dummyContract._approvePendingOnboardDigestPure_0(targetKeyId_0);
  },
  setMemberAccessDigestPure: (...args_0) => {
    if (args_0.length !== 3) {
      throw new __compactRuntime.CompactError(`setMemberAccessDigestPure: expected 3 arguments (as invoked from Typescript), received ${args_0.length}`);
    }
    const targetKeyId_0 = args_0[0];
    const level_0 = args_0[1];
    const rand_0 = args_0[2];
    if (!(targetKeyId_0.buffer instanceof ArrayBuffer && targetKeyId_0.BYTES_PER_ELEMENT === 1 && targetKeyId_0.length === 32)) {
      __compactRuntime.typeError('setMemberAccessDigestPure',
                                 'argument 1',
                                 'pipeline2.compact line 1311 char 1',
                                 'Bytes<32>',
                                 targetKeyId_0)
    }
    if (!(typeof(level_0) === 'number' && level_0 >= 0 && level_0 <= 2)) {
      __compactRuntime.typeError('setMemberAccessDigestPure',
                                 'argument 2',
                                 'pipeline2.compact line 1311 char 1',
                                 'Enum<AccessLevel, NONE, VIEWER, CONTRIBUTOR>',
                                 level_0)
    }
    if (!(rand_0.buffer instanceof ArrayBuffer && rand_0.BYTES_PER_ELEMENT === 1 && rand_0.length === 32)) {
      __compactRuntime.typeError('setMemberAccessDigestPure',
                                 'argument 3',
                                 'pipeline2.compact line 1311 char 1',
                                 'Bytes<32>',
                                 rand_0)
    }
    return _dummyContract._setMemberAccessDigestPure_0(targetKeyId_0,
                                                       level_0,
                                                       rand_0);
  },
  setProjectInfoDigestPure: (...args_0) => {
    if (args_0.length !== 4) {
      throw new __compactRuntime.CompactError(`setProjectInfoDigestPure: expected 4 arguments (as invoked from Typescript), received ${args_0.length}`);
    }
    const nameHash_0 = args_0[0];
    const descriptionHash_0 = args_0[1];
    const scopeHash_0 = args_0[2];
    const rand_0 = args_0[3];
    if (!(nameHash_0.buffer instanceof ArrayBuffer && nameHash_0.BYTES_PER_ELEMENT === 1 && nameHash_0.length === 32)) {
      __compactRuntime.typeError('setProjectInfoDigestPure',
                                 'argument 1',
                                 'pipeline2.compact line 1315 char 1',
                                 'Bytes<32>',
                                 nameHash_0)
    }
    if (!(descriptionHash_0.buffer instanceof ArrayBuffer && descriptionHash_0.BYTES_PER_ELEMENT === 1 && descriptionHash_0.length === 32)) {
      __compactRuntime.typeError('setProjectInfoDigestPure',
                                 'argument 2',
                                 'pipeline2.compact line 1315 char 1',
                                 'Bytes<32>',
                                 descriptionHash_0)
    }
    if (!(scopeHash_0.buffer instanceof ArrayBuffer && scopeHash_0.BYTES_PER_ELEMENT === 1 && scopeHash_0.length === 32)) {
      __compactRuntime.typeError('setProjectInfoDigestPure',
                                 'argument 3',
                                 'pipeline2.compact line 1315 char 1',
                                 'Bytes<32>',
                                 scopeHash_0)
    }
    if (!(rand_0.buffer instanceof ArrayBuffer && rand_0.BYTES_PER_ELEMENT === 1 && rand_0.length === 32)) {
      __compactRuntime.typeError('setProjectInfoDigestPure',
                                 'argument 4',
                                 'pipeline2.compact line 1315 char 1',
                                 'Bytes<32>',
                                 rand_0)
    }
    return _dummyContract._setProjectInfoDigestPure_0(nameHash_0,
                                                      descriptionHash_0,
                                                      scopeHash_0,
                                                      rand_0);
  },
  accessLevelMeetsPure: (...args_0) => {
    if (args_0.length !== 2) {
      throw new __compactRuntime.CompactError(`accessLevelMeetsPure: expected 2 arguments (as invoked from Typescript), received ${args_0.length}`);
    }
    const level_0 = args_0[0];
    const required_0 = args_0[1];
    if (!(typeof(level_0) === 'number' && level_0 >= 0 && level_0 <= 2)) {
      __compactRuntime.typeError('accessLevelMeetsPure',
                                 'argument 1',
                                 'pipeline2.compact line 1327 char 1',
                                 'Enum<AccessLevel, NONE, VIEWER, CONTRIBUTOR>',
                                 level_0)
    }
    if (!(typeof(required_0) === 'number' && required_0 >= 0 && required_0 <= 2)) {
      __compactRuntime.typeError('accessLevelMeetsPure',
                                 'argument 2',
                                 'pipeline2.compact line 1327 char 1',
                                 'Enum<AccessLevel, NONE, VIEWER, CONTRIBUTOR>',
                                 required_0)
    }
    return _dummyContract._accessLevelMeetsPure_0(level_0, required_0);
  },
  submitTaskCommitmentPure: (...args_0) => {
    if (args_0.length !== 8) {
      throw new __compactRuntime.CompactError(`submitTaskCommitmentPure: expected 8 arguments (as invoked from Typescript), received ${args_0.length}`);
    }
    const taskId_0 = args_0[0];
    const segmentId_0 = args_0[1];
    const contractorId_0 = args_0[2];
    const timestamp_0 = args_0[3];
    const status_0 = args_0[4];
    const reportHash_0 = args_0[5];
    const measurementsHash_0 = args_0[6];
    const rand_0 = args_0[7];
    if (!(taskId_0.buffer instanceof ArrayBuffer && taskId_0.BYTES_PER_ELEMENT === 1 && taskId_0.length === 32)) {
      __compactRuntime.typeError('submitTaskCommitmentPure',
                                 'argument 1',
                                 'pipeline2.compact line 1345 char 1',
                                 'Bytes<32>',
                                 taskId_0)
    }
    if (!(segmentId_0.buffer instanceof ArrayBuffer && segmentId_0.BYTES_PER_ELEMENT === 1 && segmentId_0.length === 32)) {
      __compactRuntime.typeError('submitTaskCommitmentPure',
                                 'argument 2',
                                 'pipeline2.compact line 1345 char 1',
                                 'Bytes<32>',
                                 segmentId_0)
    }
    if (!(contractorId_0.buffer instanceof ArrayBuffer && contractorId_0.BYTES_PER_ELEMENT === 1 && contractorId_0.length === 32)) {
      __compactRuntime.typeError('submitTaskCommitmentPure',
                                 'argument 3',
                                 'pipeline2.compact line 1345 char 1',
                                 'Bytes<32>',
                                 contractorId_0)
    }
    if (!(typeof(timestamp_0) === 'bigint' && timestamp_0 >= 0n && timestamp_0 <= 18446744073709551615n)) {
      __compactRuntime.typeError('submitTaskCommitmentPure',
                                 'argument 4',
                                 'pipeline2.compact line 1345 char 1',
                                 'Uint<0..18446744073709551616>',
                                 timestamp_0)
    }
    if (!(typeof(status_0) === 'number' && status_0 >= 0 && status_0 <= 2)) {
      __compactRuntime.typeError('submitTaskCommitmentPure',
                                 'argument 5',
                                 'pipeline2.compact line 1345 char 1',
                                 'Enum<Status, PENDING, COMPLETED, FAILED>',
                                 status_0)
    }
    if (!(reportHash_0.buffer instanceof ArrayBuffer && reportHash_0.BYTES_PER_ELEMENT === 1 && reportHash_0.length === 32)) {
      __compactRuntime.typeError('submitTaskCommitmentPure',
                                 'argument 6',
                                 'pipeline2.compact line 1345 char 1',
                                 'Bytes<32>',
                                 reportHash_0)
    }
    if (!(measurementsHash_0.buffer instanceof ArrayBuffer && measurementsHash_0.BYTES_PER_ELEMENT === 1 && measurementsHash_0.length === 32)) {
      __compactRuntime.typeError('submitTaskCommitmentPure',
                                 'argument 7',
                                 'pipeline2.compact line 1345 char 1',
                                 'Bytes<32>',
                                 measurementsHash_0)
    }
    if (!(rand_0.buffer instanceof ArrayBuffer && rand_0.BYTES_PER_ELEMENT === 1 && rand_0.length === 32)) {
      __compactRuntime.typeError('submitTaskCommitmentPure',
                                 'argument 8',
                                 'pipeline2.compact line 1345 char 1',
                                 'Bytes<32>',
                                 rand_0)
    }
    return _dummyContract._submitTaskCommitmentPure_0(taskId_0,
                                                      segmentId_0,
                                                      contractorId_0,
                                                      timestamp_0,
                                                      status_0,
                                                      reportHash_0,
                                                      measurementsHash_0,
                                                      rand_0);
  },
  memberAccessCommitmentPure: (...args_0) => {
    if (args_0.length !== 2) {
      throw new __compactRuntime.CompactError(`memberAccessCommitmentPure: expected 2 arguments (as invoked from Typescript), received ${args_0.length}`);
    }
    const level_0 = args_0[0];
    const rand_0 = args_0[1];
    if (!(typeof(level_0) === 'number' && level_0 >= 0 && level_0 <= 2)) {
      __compactRuntime.typeError('memberAccessCommitmentPure',
                                 'argument 1',
                                 'pipeline2.compact line 1362 char 1',
                                 'Enum<AccessLevel, NONE, VIEWER, CONTRIBUTOR>',
                                 level_0)
    }
    if (!(rand_0.buffer instanceof ArrayBuffer && rand_0.BYTES_PER_ELEMENT === 1 && rand_0.length === 32)) {
      __compactRuntime.typeError('memberAccessCommitmentPure',
                                 'argument 2',
                                 'pipeline2.compact line 1362 char 1',
                                 'Bytes<32>',
                                 rand_0)
    }
    return _dummyContract._memberAccessCommitmentPure_0(level_0, rand_0);
  },
  projectInfoCommitmentPure: (...args_0) => {
    if (args_0.length !== 4) {
      throw new __compactRuntime.CompactError(`projectInfoCommitmentPure: expected 4 arguments (as invoked from Typescript), received ${args_0.length}`);
    }
    const nameHash_0 = args_0[0];
    const descriptionHash_0 = args_0[1];
    const scopeHash_0 = args_0[2];
    const rand_0 = args_0[3];
    if (!(nameHash_0.buffer instanceof ArrayBuffer && nameHash_0.BYTES_PER_ELEMENT === 1 && nameHash_0.length === 32)) {
      __compactRuntime.typeError('projectInfoCommitmentPure',
                                 'argument 1',
                                 'pipeline2.compact line 1367 char 1',
                                 'Bytes<32>',
                                 nameHash_0)
    }
    if (!(descriptionHash_0.buffer instanceof ArrayBuffer && descriptionHash_0.BYTES_PER_ELEMENT === 1 && descriptionHash_0.length === 32)) {
      __compactRuntime.typeError('projectInfoCommitmentPure',
                                 'argument 2',
                                 'pipeline2.compact line 1367 char 1',
                                 'Bytes<32>',
                                 descriptionHash_0)
    }
    if (!(scopeHash_0.buffer instanceof ArrayBuffer && scopeHash_0.BYTES_PER_ELEMENT === 1 && scopeHash_0.length === 32)) {
      __compactRuntime.typeError('projectInfoCommitmentPure',
                                 'argument 3',
                                 'pipeline2.compact line 1367 char 1',
                                 'Bytes<32>',
                                 scopeHash_0)
    }
    if (!(rand_0.buffer instanceof ArrayBuffer && rand_0.BYTES_PER_ELEMENT === 1 && rand_0.length === 32)) {
      __compactRuntime.typeError('projectInfoCommitmentPure',
                                 'argument 4',
                                 'pipeline2.compact line 1367 char 1',
                                 'Bytes<32>',
                                 rand_0)
    }
    return _dummyContract._projectInfoCommitmentPure_0(nameHash_0,
                                                       descriptionHash_0,
                                                       scopeHash_0,
                                                       rand_0);
  }
};
export const contractReferenceLocations =
  { tag: 'publicLedgerArray', indices: { } };
//# sourceMappingURL=index.js.map
