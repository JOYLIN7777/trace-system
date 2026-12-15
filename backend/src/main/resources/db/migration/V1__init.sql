-- ============================================================
-- 代码与业务全链路追溯系统 初始化建表脚本
-- 数据库: PostgreSQL
-- 说明: 所有业务表统一包含逻辑删除、乐观锁与审计字段
-- ============================================================

-- 项目档案表
CREATE TABLE project_archive (
    id            BIGSERIAL     NOT NULL,
    project_code  VARCHAR(64)   NOT NULL,
    project_name  VARCHAR(128)  NOT NULL,
    tech_stack    TEXT,
    module_count  INTEGER       NOT NULL DEFAULT 0,
    owner         VARCHAR(64),
    status        VARCHAR(32),
    description   TEXT,
    deleted       INTEGER       NOT NULL DEFAULT 0,
    version       INTEGER       NOT NULL DEFAULT 0,
    create_time   TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    update_time   TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    create_by     VARCHAR(64),
    update_by     VARCHAR(64),
    CONSTRAINT pk_project_archive PRIMARY KEY (id)
);

COMMENT ON TABLE project_archive IS '项目档案表，记录项目基本信息与技术构成';
COMMENT ON COLUMN project_archive.id IS '主键标识';
COMMENT ON COLUMN project_archive.project_code IS '项目编码，全局唯一';
COMMENT ON COLUMN project_archive.project_name IS '项目名称';
COMMENT ON COLUMN project_archive.tech_stack IS '项目技术栈描述';
COMMENT ON COLUMN project_archive.module_count IS '项目模块数量';
COMMENT ON COLUMN project_archive.owner IS '项目负责人';
COMMENT ON COLUMN project_archive.status IS '项目状态，取值参见ProjectStatusEnum';
COMMENT ON COLUMN project_archive.description IS '项目描述与备注';
COMMENT ON COLUMN project_archive.deleted IS '逻辑删除标记，0未删除，1已删除';
COMMENT ON COLUMN project_archive.version IS '乐观锁版本号';
COMMENT ON COLUMN project_archive.create_time IS '创建时间';
COMMENT ON COLUMN project_archive.update_time IS '更新时间';
COMMENT ON COLUMN project_archive.create_by IS '创建人';
COMMENT ON COLUMN project_archive.update_by IS '更新人';

CREATE UNIQUE INDEX uk_project_archive_code ON project_archive (project_code) WHERE deleted = 0;
CREATE INDEX idx_project_archive_status ON project_archive (status) WHERE deleted = 0;

-- 接口档案表
CREATE TABLE interface_archive (
    id             BIGSERIAL     NOT NULL,
    interface_id   VARCHAR(64)   NOT NULL,
    name           VARCHAR(128)  NOT NULL,
    path           VARCHAR(256)  NOT NULL,
    method         VARCHAR(16),
    module         VARCHAR(64),
    summary        VARCHAR(512),
    detail_rules   TEXT,
    calls          TEXT,
    called_by      TEXT,
    related_tables TEXT,
    owner          VARCHAR(64),
    status         VARCHAR(32),
    deleted        INTEGER       NOT NULL DEFAULT 0,
    version        INTEGER       NOT NULL DEFAULT 0,
    create_time    TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    update_time    TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    create_by      VARCHAR(64),
    update_by      VARCHAR(64),
    CONSTRAINT pk_interface_archive PRIMARY KEY (id)
);

COMMENT ON TABLE interface_archive IS '接口档案表，记录接口契约、调用关系与关联表';
COMMENT ON COLUMN interface_archive.id IS '主键标识';
COMMENT ON COLUMN interface_archive.interface_id IS '接口标识，如API-AUTH-001';
COMMENT ON COLUMN interface_archive.name IS '接口名称';
COMMENT ON COLUMN interface_archive.path IS '接口请求路径';
COMMENT ON COLUMN interface_archive.method IS 'HTTP请求方法，取值参见HttpMethodEnum';
COMMENT ON COLUMN interface_archive.module IS '接口所属业务模块';
COMMENT ON COLUMN interface_archive.summary IS '接口功能摘要';
COMMENT ON COLUMN interface_archive.detail_rules IS '接口详细规则说明';
COMMENT ON COLUMN interface_archive.calls IS '本接口依赖调用的其他接口清单';
COMMENT ON COLUMN interface_archive.called_by IS '调用本接口的上游接口清单';
COMMENT ON COLUMN interface_archive.related_tables IS '接口关联的数据库表清单';
COMMENT ON COLUMN interface_archive.owner IS '接口负责人';
COMMENT ON COLUMN interface_archive.status IS '接口状态，取值参见InterfaceStatusEnum';
COMMENT ON COLUMN interface_archive.deleted IS '逻辑删除标记，0未删除，1已删除';
COMMENT ON COLUMN interface_archive.version IS '乐观锁版本号';
COMMENT ON COLUMN interface_archive.create_time IS '创建时间';
COMMENT ON COLUMN interface_archive.update_time IS '更新时间';
COMMENT ON COLUMN interface_archive.create_by IS '创建人';
COMMENT ON COLUMN interface_archive.update_by IS '更新人';

CREATE UNIQUE INDEX uk_interface_archive_id ON interface_archive (interface_id) WHERE deleted = 0;
CREATE INDEX idx_interface_archive_module ON interface_archive (module) WHERE deleted = 0;
CREATE INDEX idx_interface_archive_status ON interface_archive (status) WHERE deleted = 0;

-- 变更记录表
CREATE TABLE change_record (
    id           BIGSERIAL     NOT NULL,
    change_no    VARCHAR(64)   NOT NULL,
    summary      VARCHAR(512)  NOT NULL,
    change_type  VARCHAR(32),
    reason       TEXT,
    source       VARCHAR(128),
    requester    VARCHAR(64),
    author       VARCHAR(64),
    reviewer     VARCHAR(64),
    commit_hash  VARCHAR(64),
    branch       VARCHAR(128),
    affected_apis TEXT,
    breaking     BOOLEAN       NOT NULL DEFAULT FALSE,
    notes        TEXT,
    status       VARCHAR(32),
    deploy_time  TIMESTAMP,
    deleted      INTEGER       NOT NULL DEFAULT 0,
    version      INTEGER       NOT NULL DEFAULT 0,
    create_time  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    update_time  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    create_by    VARCHAR(64),
    update_by    VARCHAR(64),
    CONSTRAINT pk_change_record PRIMARY KEY (id)
);

COMMENT ON TABLE change_record IS '变更记录表，记录每次代码与配置变更的全链路信息';
COMMENT ON COLUMN change_record.id IS '主键标识';
COMMENT ON COLUMN change_record.change_no IS '变更编号，如CHG-20261215-001';
COMMENT ON COLUMN change_record.summary IS '变更摘要说明';
COMMENT ON COLUMN change_record.change_type IS '变更类型，取值参见ChangeTypeEnum';
COMMENT ON COLUMN change_record.reason IS '变更原因';
COMMENT ON COLUMN change_record.source IS '变更来源，如需求单号或缺陷单号';
COMMENT ON COLUMN change_record.requester IS '变更发起人';
COMMENT ON COLUMN change_record.author IS '变更编写人';
COMMENT ON COLUMN change_record.reviewer IS '变更评审人';
COMMENT ON COLUMN change_record.commit_hash IS '代码提交哈希值';
COMMENT ON COLUMN change_record.branch IS '代码所在分支名称';
COMMENT ON COLUMN change_record.affected_apis IS '受影响的接口清单';
COMMENT ON COLUMN change_record.breaking IS '是否为破坏性变更';
COMMENT ON COLUMN change_record.notes IS '变更备注说明';
COMMENT ON COLUMN change_record.status IS '变更状态，取值参见ChangeStatusEnum';
COMMENT ON COLUMN change_record.deploy_time IS '变更发布时间';
COMMENT ON COLUMN change_record.deleted IS '逻辑删除标记，0未删除，1已删除';
COMMENT ON COLUMN change_record.version IS '乐观锁版本号';
COMMENT ON COLUMN change_record.create_time IS '创建时间';
COMMENT ON COLUMN change_record.update_time IS '更新时间';
COMMENT ON COLUMN change_record.create_by IS '创建人';
COMMENT ON COLUMN change_record.update_by IS '更新人';

CREATE UNIQUE INDEX uk_change_record_no ON change_record (change_no) WHERE deleted = 0;
CREATE INDEX idx_change_record_status ON change_record (status) WHERE deleted = 0;
CREATE INDEX idx_change_record_type ON change_record (change_type) WHERE deleted = 0;

-- 运维手册表
CREATE TABLE ops_runbook (
    id         BIGSERIAL     NOT NULL,
    title      VARCHAR(128)  NOT NULL,
    category   VARCHAR(32),
    content    TEXT,
    severity   VARCHAR(16),
    owner      VARCHAR(64),
    deleted    INTEGER       NOT NULL DEFAULT 0,
    version    INTEGER       NOT NULL DEFAULT 0,
    create_time TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    update_time TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    create_by  VARCHAR(64),
    update_by  VARCHAR(64),
    CONSTRAINT pk_ops_runbook PRIMARY KEY (id)
);

COMMENT ON TABLE ops_runbook IS '运维手册表，记录部署、监控、故障与备份场景的操作指南';
COMMENT ON COLUMN ops_runbook.id IS '主键标识';
COMMENT ON COLUMN ops_runbook.title IS '手册标题';
COMMENT ON COLUMN ops_runbook.category IS '手册分类，取值参见RunbookCategoryEnum';
COMMENT ON COLUMN ops_runbook.content IS '手册详细内容';
COMMENT ON COLUMN ops_runbook.severity IS '严重程度，取值参见SeverityEnum';
COMMENT ON COLUMN ops_runbook.owner IS '手册负责人';
COMMENT ON COLUMN ops_runbook.deleted IS '逻辑删除标记，0未删除，1已删除';
COMMENT ON COLUMN ops_runbook.version IS '乐观锁版本号';
COMMENT ON COLUMN ops_runbook.create_time IS '创建时间';
COMMENT ON COLUMN ops_runbook.update_time IS '更新时间';
COMMENT ON COLUMN ops_runbook.create_by IS '创建人';
COMMENT ON COLUMN ops_runbook.update_by IS '更新人';

CREATE INDEX idx_ops_runbook_category ON ops_runbook (category) WHERE deleted = 0;
CREATE INDEX idx_ops_runbook_severity ON ops_runbook (severity) WHERE deleted = 0;
