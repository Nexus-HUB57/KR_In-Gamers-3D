//! Núcleo determinístico e fail-closed para jobs dos agentes Adan/Eva.
//!
//! Este crate não gera meshes ou texturas por si só. Ele fornece a fronteira
//! executável para sistemas de produção: valida entrada, limita recursos,
//! produz um replay token estável e impede dependências de rede implícitas.

const MAX_INPUT_BYTES: usize = 64 * 1024 * 1024;
const MAX_STEPS: u32 = 1024;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Agent {
    Adan,
    Eva,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ProcessingKind {
    Geometry,
    Animation,
    Texture,
    Material,
    Shader,
    Quality,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct JobSpec {
    pub agent: Agent,
    pub kind: ProcessingKind,
    pub job_id: String,
    pub seed: u64,
    pub steps: u32,
    pub input: Vec<u8>,
    pub allow_network: bool,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ProcessingReport {
    pub job_id: String,
    pub replay_token: u64,
    pub bounded_memory_bytes: usize,
    pub output_kind: ProcessingKind,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct JointOrchestration {
    pub workspace_id: String,
    pub seed: u64,
    pub steps: u32,
    pub input: Vec<u8>,
    pub allow_network: bool,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct JointReport {
    pub workspace_id: String,
    pub adan: ProcessingReport,
    pub eva: ProcessingReport,
    pub joint_replay_token: u64,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub enum JobError {
    EmptyWorkspace,
    EmptyJobId,
    EmptyInput,
    InputTooLarge { actual: usize, maximum: usize },
    StepsOutOfRange { actual: u32, maximum: u32 },
    NetworkDependencyForbidden,
    AgentKindMismatch,
}

impl JointOrchestration {
    pub fn execute(&self) -> Result<JointReport, JobError> {
        if self.workspace_id.trim().is_empty() {
            return Err(JobError::EmptyWorkspace);
        }
        let adan = JobSpec {
            agent: Agent::Adan,
            kind: ProcessingKind::Geometry,
            job_id: format!("{}.adan.geometry", self.workspace_id),
            seed: self.seed,
            steps: self.steps,
            input: self.input.clone(),
            allow_network: self.allow_network,
        }
        .execute()?;
        let eva = JobSpec {
            agent: Agent::Eva,
            kind: ProcessingKind::Texture,
            job_id: format!("{}.eva.texture", self.workspace_id),
            seed: self.seed,
            steps: self.steps,
            input: self.input.clone(),
            allow_network: self.allow_network,
        }
        .execute()?;
        Ok(JointReport {
            workspace_id: self.workspace_id.clone(),
            joint_replay_token: adan.replay_token.rotate_left(17) ^ eva.replay_token,
            adan,
            eva,
        })
    }
}

impl JobSpec {
    pub fn validate(&self) -> Result<(), JobError> {
        if self.job_id.trim().is_empty() {
            return Err(JobError::EmptyJobId);
        }
        if self.input.is_empty() {
            return Err(JobError::EmptyInput);
        }
        if self.input.len() > MAX_INPUT_BYTES {
            return Err(JobError::InputTooLarge {
                actual: self.input.len(),
                maximum: MAX_INPUT_BYTES,
            });
        }
        if self.steps == 0 || self.steps > MAX_STEPS {
            return Err(JobError::StepsOutOfRange {
                actual: self.steps,
                maximum: MAX_STEPS,
            });
        }
        if self.allow_network {
            return Err(JobError::NetworkDependencyForbidden);
        }
        if matches!(self.agent, Agent::Adan)
            && matches!(
                self.kind,
                ProcessingKind::Texture | ProcessingKind::Material | ProcessingKind::Shader
            )
        {
            return Err(JobError::AgentKindMismatch);
        }
        if matches!(self.agent, Agent::Eva)
            && matches!(
                self.kind,
                ProcessingKind::Geometry | ProcessingKind::Animation
            )
        {
            return Err(JobError::AgentKindMismatch);
        }
        Ok(())
    }

    pub fn execute(&self) -> Result<ProcessingReport, JobError> {
        self.validate()?;
        let mut state = self.seed ^ 0xcbf29ce484222325;
        for byte in self.job_id.as_bytes().iter().chain(self.input.iter()) {
            state ^= u64::from(*byte);
            state = state.wrapping_mul(0x100000001b3);
        }
        state ^= u64::from(self.steps);
        state = state.rotate_left(self.steps % 64);
        Ok(ProcessingReport {
            job_id: self.job_id.clone(),
            replay_token: state,
            bounded_memory_bytes: self.input.len().saturating_add(256),
            output_kind: self.kind,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn adan_job() -> JobSpec {
        JobSpec {
            agent: Agent::Adan,
            kind: ProcessingKind::Geometry,
            job_id: "adan.geometry.001".into(),
            seed: 57,
            steps: 32,
            input: b"mesh-source".to_vec(),
            allow_network: false,
        }
    }

    #[test]
    fn replay_is_deterministic() {
        assert_eq!(adan_job().execute(), adan_job().execute());
    }

    #[test]
    fn network_is_fail_closed() {
        let mut job = adan_job();
        job.allow_network = true;
        assert_eq!(job.execute(), Err(JobError::NetworkDependencyForbidden));
    }

    #[test]
    fn empty_input_is_rejected() {
        let mut job = adan_job();
        job.input.clear();
        assert_eq!(job.execute(), Err(JobError::EmptyInput));
    }

    #[test]
    fn step_budget_is_bounded() {
        let mut job = adan_job();
        job.steps = MAX_STEPS + 1;
        assert_eq!(
            job.execute(),
            Err(JobError::StepsOutOfRange {
                actual: 1025,
                maximum: 1024
            })
        );
    }

    #[test]
    fn agent_specialization_is_enforced() {
        let mut job = adan_job();
        job.kind = ProcessingKind::Texture;
        assert_eq!(job.execute(), Err(JobError::AgentKindMismatch));
    }

    #[test]
    fn eva_texture_job_is_valid() {
        let job = JobSpec {
            agent: Agent::Eva,
            kind: ProcessingKind::Texture,
            job_id: "eva.texture.001".into(),
            seed: 57,
            steps: 8,
            input: b"pbr-source".to_vec(),
            allow_network: false,
        };
        let report = job.execute().expect("valid Eva job");
        assert_eq!(report.output_kind, ProcessingKind::Texture);
        assert!(report.bounded_memory_bytes >= job.input.len());
    }

    #[test]
    fn joint_orchestration_is_deterministic() {
        let plan = JointOrchestration {
            workspace_id: "forge3d.sandbox.001".into(),
            seed: 57,
            steps: 16,
            input: b"shared-design-input".to_vec(),
            allow_network: false,
        };
        assert_eq!(plan.execute(), plan.execute());
        let report = plan.execute().expect("valid joint orchestration");
        assert_eq!(report.workspace_id, "forge3d.sandbox.001");
        assert_ne!(report.adan.replay_token, report.eva.replay_token);
    }

    #[test]
    fn joint_orchestration_rejects_empty_workspace() {
        let plan = JointOrchestration {
            workspace_id: " ".into(),
            seed: 57,
            steps: 16,
            input: b"shared-design-input".to_vec(),
            allow_network: false,
        };
        assert_eq!(plan.execute(), Err(JobError::EmptyWorkspace));
    }
}
