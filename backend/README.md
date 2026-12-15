# 代码与业务全链路追溯系统后端

## 一、项目简介

本模块为"代码与业务全链路追溯系统"的企业级Java后端服务，用于统一管理项目档案、接口档案、变更记录与运维手册四类核心资料，帮助接手开发与运维人员快速了解项目全貌、接口契约、变更历史及运维处置方式。

## 二、技术栈

| 技术 | 版本 | 用途 |
| --- | --- | --- |
| Spring Boot | 3.4.5 | 应用框架与自动配置 |
| Java | 17 | 运行与编译环境 |
| Maven | 3.8.9 | 依赖与构建管理 |
| PostgreSQL | 业界主流版本 | 业务数据存储 |
| MyBatis-Plus | 3.5.7 | 持久层与分页、乐观锁插件 |
| Lombok | Spring Boot托管版本 | 消除样板代码 |
| springdoc-openapi | 2.8.6 | OpenAPI接口文档与Swagger UI |
| Flyway | Spring Boot托管版本 | 数据库版本迁移 |
| validation | Spring Boot托管版本 | 参数校验 |

## 三、目录结构

```text
backend/
├── pom.xml
├── README.md
└── src/main/
    ├── java/com/trace/system/
    │   ├── TraceSystemApplication.java   启动入口
    │   ├── common/                       统一返回体、状态码、审计基类
    │   ├── config/                       CORS、MyBatis-Plus、审计填充、接口文档
    │   ├── controller/                   四个业务域的REST接口
    │   ├── dto/req/                      请求与分页查询对象
    │   ├── dto/resp/                     响应对象
    │   ├── entity/                       四个业务域实体类
    │   ├── enums/                        状态、类型、分类等业务枚举
    │   ├── exception/                    业务异常与全局异常处理器
    │   ├── mapper/                       MyBatis-Plus数据访问接口
    │   └── service/                      服务接口及impl实现
    └── resources/
        ├── application.yml               主配置（不含明文密码）
        ├── application-dev.yml           开发环境配置
        ├── application-test.yml          测试环境配置
        ├── application-prod.yml          生产环境配置
        └── db/migration/V1__init.sql     初始化建表脚本
```

## 四、本地启动步骤

1. 确认已安装Java17、Maven3.8.9与PostgreSQL，并将Maven可执行文件加入PATH。
2. 在PostgreSQL中创建数据库，例如`trace_system`。
3. 根据所在环境设置环境变量，开发环境可直接参考默认值。
4. 编译并启动应用：

```bash
cd backend
mvn -q -DskipTests compile
mvn spring-boot:run
```

5. 应用默认监听8080端口，接口文档地址为`http://localhost:8080/swagger-ui.html`，OpenAPI元数据地址为`http://localhost:8080/v3/api-docs`。
6. 切换环境时使用`-Dspring-boot.run.profiles=test`或设置环境变量`SPRING_PROFILES_ACTIVE=prod`。

## 五、环境变量

| 变量名 | 说明 | 默认值 |
| --- | --- | --- |
| `SPRING_PROFILES_ACTIVE` | 激活的环境配置 | `dev` |
| `SERVER_PORT` | 服务监听端口 | `8080` |
| `DB_URL` | PostgreSQL连接地址 | 开发环境指向本地trace_system库 |
| `DB_USERNAME` | 数据库用户名 | `postgres` |
| `DB_PASSWORD` | 数据库密码 | 开发环境为`postgres`，生产环境必须显式注入 |

生产环境的数据库连接三要素没有默认值，必须通过环境变量提供，避免密码进入代码仓库。

## 六、数据库初始化

应用启动时由Flyway自动执行`src/main/resources/db/migration/V1__init.sql`，无需手工建表。脚本创建以下四张表，并为每张表的每个字段添加PostgreSQL的`COMMENT ON COLUMN`注释：

- `project_archive`：项目档案表，记录项目编码、名称、技术栈、模块数量、负责人与状态。
- `interface_archive`：接口档案表，记录接口标识、路径、请求方法、调用关系与关联表。
- `change_record`：变更记录表，记录变更编号、类型、提交信息、影响范围与发布状态。
- `ops_runbook`：运维手册表，记录部署、监控、故障、备份场景的操作指南。

四张表统一包含逻辑删除字段`deleted`、乐观锁字段`version`，以及`create_time`、`update_time`、`create_by`、`update_by`四类审计字段；唯一性约束建立在未删除记录的部分索引上。生产环境首次接入已有数据库时，请先评估`baseline-on-migrate`配置。

## 七、接口清单

四个业务域路径前缀分别为`/api/v1/projects`、`/api/v1/interfaces`、`/api/v1/changes`、`/api/v1/runbooks`，每个域均提供完整CRUD：

| 功能 | 方法与路径 | 说明 |
| --- | --- | --- |
| 分页列表 | `GET /page` | 支持关键字与状态筛选，按创建时间倒序 |
| 详情 | `GET /{id}` | 按主键查询单条记录 |
| 新增 | `POST` | 请求体提交业务字段，唯一编码冲突时返回错误 |
| 修改 | `PUT /{id}` | 路径携带主键，请求体提交业务字段 |
| 删除 | `DELETE /{id}` | 逻辑删除，保留审计痕迹 |

## 八、统一响应结构

所有接口均返回以下结构，`traceId`为每次响应自动生成的链路追踪标识：

```json
{
  "code": 200,
  "message": "操作成功",
  "data": {},
  "traceId": "32位无横线字符串"
}
```

业务失败时`code`为具体错误码，错误码定义见`ResultCode`枚举，业务异常见`BusinessException`，统一处理见`GlobalExceptionHandler`。

## 九、代码规范约定

- 包路径统一以`com.trace.system`开头，按controller、service、service.impl、mapper、entity、dto、config、common、exception、enums分层，禁止跨层反向依赖。
- 所有对外响应必须使用`Result<T>`封装，禁止直接返回裸对象。
- 业务异常统一抛出`BusinessException`，由全局异常处理器转换，禁止在Controller中自行捕获吞掉异常。
- 请求参数使用`jakarta.validation`注解校验，分页统一使用MyBatis-Plus的`Page`与`IPage`。
- 实体统一继承`BaseEntity`，逻辑删除、乐观锁与审计字段由`MetaObjectHandlerConfig`自动填充，禁止手工赋值。
- 每个public类与public方法均编写中文Javadoc，说明用途、参数与返回值。
- 命名保持统一：请求对象以Req结尾，响应对象以Resp结尾，查询对象以QueryReq结尾，服务实现以ServiceImpl结尾。
- 日志统一使用slf4j（Lombok的`@Slf4j`），禁止使用`System.out.println`输出调试信息。
- 中文与字母、数字之间不加空格，例如写"8年Java后端"而非"8 年 Java 后端"。
- 禁止提交TODO占位、mock假数据与示例性质代码，所有实现均为可直接运行的业务代码。
