# 多阶段构建：Maven 打包 → JRE 17 运行
ARG MAVEN_IMAGE=maven:3.9-eclipse-temurin-17
ARG JRE_IMAGE=eclipse-temurin:17-jre

FROM ${MAVEN_IMAGE} AS build
WORKDIR /build
# 容器内直连 Maven Central 只有约 100KB/s，改走阿里云镜像（见 docker/settings.xml）
COPY docker/settings.xml /root/.m2/settings.xml
COPY pom.xml .
COPY src ./src
# 依赖缓存挂载：/root/.m2/repository 跨构建复用，改源码只需重新编译，不必重下依赖；
# -Dmaven.test.skip=true 跳过测试编译，少下载一批测试依赖
RUN --mount=type=cache,target=/root/.m2/repository \
    mvn -B -Dmaven.test.skip=true package

FROM ${JRE_IMAGE}
# SVN 地址导入需要命令行 svn 客户端；国内网络把 apt 源替换为阿里云镜像，避免 archive.ubuntu.com 卡住
RUN sed -i 's#http://archive.ubuntu.com/ubuntu/#http://mirrors.aliyun.com/ubuntu/#g; s#http://security.ubuntu.com/ubuntu/#http://mirrors.aliyun.com/ubuntu/#g' /etc/apt/sources.list.d/ubuntu.sources \
    && apt-get update -qq && apt-get install -y -qq --no-install-recommends subversion \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV TZ=Asia/Shanghai \
    JAVA_OPTS="-Xms256m -Xmx512m"
COPY --from=build /build/target/*.jar app.jar
EXPOSE 8080
ENTRYPOINT ["sh", "-c", "java $JAVA_OPTS -jar app.jar"]
